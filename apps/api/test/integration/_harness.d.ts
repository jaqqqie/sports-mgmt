/**
 * Types of the integration test world (stage 4 contract; T028 builds `setup.ts` to match, types only here).
 *
 * Every integration file does:
 *
 *   import { createWorld } from "./setup.js";          // T028 exports `createWorld: () => Promise<World>`
 *   import type { Actor, World } from "./_harness.js";
 *   let w: World;
 *   beforeAll(async () => { w = await createWorld(); });
 *   afterAll(async () => { await w.close(); });
 *
 * Rules the implementation of `createWorld` must follow:
 *  - The Hono app runs IN PROCESS (`createApp(deps).fetch`, no socket) against the local Supabase stack
 *    (real GoTrue, real Postgres, the migrations applied), with `PUSH_SENDER=fake`.
 *  - It may be called once per test file. The database is NOT reset between files, so every test makes its
 *    own users (unique e-mail addresses) and only asserts on rows it created. Files run one at a time
 *    (`turbo test:integration --concurrency=1`).
 *  - Personas get REAL sessions: `auth.admin.generateLink({ type: "magiclink", email })` with the secret key,
 *    then `verifyOtp({ token_hash, type: "email" })` (research S1). No e-mail is sent. E-mail addresses use
 *    `example.test`.
 *  - Time is the real clock. To make an invite or acceptance "old", tests move columns with `w.sql`.
 */

import type { PushMessage } from "@sm/contracts";

export interface ProfileInput {
  firstName: string;
  lastName: string;
  /** E.164 */
  phone: string;
}

export interface ApiResponse<T = unknown> {
  status: number;
  /** Parsed JSON; `null` for 204 or an empty body. */
  body: T;
  headers: Headers;
}

export interface RequestOptions {
  json?: unknown;
  query?: Record<string, string | number | undefined>;
  headers?: Record<string, string>;
  /** Send this value as the bearer token instead of the actor's own; `null` sends no Authorization header. */
  token?: string | null;
}

/** One signed-in person on one session (access token). All calls go through the in-process app. */
export interface Actor {
  /** Unique per world call, e.g. "alice-7f3a". Lower-case. */
  readonly label: string;
  /** auth.users id (= app.adult id once a profile exists). */
  readonly userId: string;
  /** Unique example.test address. */
  readonly email: string;
  readonly firstName: string;
  readonly lastName: string;
  /** The phone given at profile creation (E.164). */
  readonly phone: string;
  /** auth.sessions id of this actor's session (the JWT `session_id` claim). */
  readonly sessionId: string;
  readonly accessToken: string;
  /** Stable random uuid used as this phone's installation id for push registration. */
  readonly installationId: string;
  /** Unique Expo token for this phone, e.g. "ExponentPushToken[abc123]". */
  readonly pushToken: string;

  request<T = unknown>(
    method: string,
    path: string,
    opts?: RequestOptions,
  ): Promise<ApiResponse<T>>;
  get<T = unknown>(path: string, opts?: Omit<RequestOptions, "json">): Promise<ApiResponse<T>>;
  post<T = unknown>(
    path: string,
    json?: unknown,
    opts?: Omit<RequestOptions, "json">,
  ): Promise<ApiResponse<T>>;
  put<T = unknown>(
    path: string,
    json?: unknown,
    opts?: Omit<RequestOptions, "json">,
  ): Promise<ApiResponse<T>>;
  patch<T = unknown>(
    path: string,
    json?: unknown,
    opts?: Omit<RequestOptions, "json">,
  ): Promise<ApiResponse<T>>;
  delete<T = unknown>(path: string, opts?: Omit<RequestOptions, "json">): Promise<ApiResponse<T>>;
}

export interface CreatedChild {
  id: string;
}

export interface World {
  /**
   * Creates an auth user with a live session. `profile` defaults to true: the actor also gets an app.adult
   * profile through `POST /v1/me/profile` (a failure here throws, it is not a test subject).
   * `profile: false` leaves them as "signed in, no profile yet". `profile: ProfileInput` picks the values.
   */
  signIn(label: string, opts?: { profile?: boolean | ProfileInput }): Promise<Actor>;

  /** A second, independent session (new access token, new auth.sessions row) for the same user: "another phone". */
  secondSession(actor: Actor): Promise<Actor>;

  /** GoTrue global sign-out for the user: deletes all of their auth.sessions rows (spike S1). */
  signOutEverywhere(actor: Actor): Promise<void>;

  /** Convenience over the public API: POST /v1/children as `actor`; throws unless 201. DOB defaults to about 8 years ago. */
  createChild(
    actor: Actor,
    input?: {
      firstName?: string;
      lastName?: string;
      preferredName?: string | null;
      dateOfBirth?: string;
      myRelationship?: string | null;
    },
  ): Promise<{ id: string; firstName: string; lastName: string; dateOfBirth: string }>;

  /**
   * Convenience over the public API: invite -> accept (as `guardian`) -> confirm (as `managing`). Throws unless every
   * step succeeds. Returns the invite id.
   */
  addGuardian(
    childId: string,
    managing: Actor,
    guardian: Actor,
    relationship?: string,
  ): Promise<{ inviteId: string }>;

  /**
   * Raw SQL as the database owner (`postgres`), for fixtures and read-only assertions that the API does not expose
   * (audit rows, outbox rows, moving `expires_at` back). Never used to create the state under test.
   */
  sql<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    params?: unknown[],
  ): Promise<T[]>;

  /** The in-process fake Expo sender (PUSH_SENDER=fake). */
  readonly push: FakePush;

  /** Runs one dispatcher pass now (claim, send via the fake sender, mark). Resolves when the pass is finished. */
  runDispatcher(): Promise<void>;
  /** Runs one receipt-check pass now (rows `sent` more than 15 minutes ago, checked through the sender). */
  runReceiptCheck(): Promise<void>;

  /** Captured structured log lines (parsed JSON) written by the app's logger since the world was created. */
  readonly logs: ReadonlyArray<Record<string, unknown>>;

  /** The `auth.users` ids deleted through the Auth Admin API by the app (age-declined, sweeps). */
  readonly deletedAuthUserIds: ReadonlyArray<string>;
  /** Make the next Auth Admin `deleteUser` call fail (once), without deleting anything. */
  failNextAuthDelete(): void;

  /** 002: gotrue factor ids deleted through the Auth Admin API by the app (resets). */
  readonly deletedFactorIds: ReadonlyArray<string>;
  /** 002: make the next Auth Admin `deleteFactor` call fail (once), without deleting anything. */
  failNextFactorDelete(): void;

  close(): Promise<void>;
}

export interface FakePush {
  /** Every message handed to the sender since the last `clear()`, in order. Validated against `PushMessage` by tests. */
  readonly messages: ReadonlyArray<PushMessage>;
  clear(): void;
  /** Make the next ticket for `token` an error ticket, e.g. { code: "DeviceNotRegistered" } or { code: "MessageRateExceeded" }. */
  failTicketFor(token: string, error: { code: string }): void;
  /** Make the sender throw a transport error (HTTP 5xx style) for the next `times` sends. */
  failTransport(times: number): void;
  /** Receipt the sender returns for a ticket id on the next receipt check. Default: { status: "ok" }. */
  setReceipt(ticketId: string, receipt: { status: "ok" } | { status: "error"; code: string }): void;
  /** Ticket ids issued so far, newest last. */
  readonly tickets: ReadonlyArray<{ ticketId: string; token: string }>;
}
