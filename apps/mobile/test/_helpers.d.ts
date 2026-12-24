/**
 * What the stage-4 mobile tests need from the shared test helpers that lane T032 builds:
 *
 *   apps/mobile/test/a11y.ts           expectAccessible
 *   apps/mobile/test/render.tsx        renderApp, VARIANTS
 *   apps/mobile/test/fake-api/index.ts createFakeApi (contract-typed; per-area handlers in fake-api/<area>.ts)
 *
 * This file is types and doc comments only. T032 implements to it; if an implementation needs a
 * different shape, change this file and the tests together (tester agent), not one side alone.
 * Tests import the runtime functions by the paths above and these types with
 * `import type { ... } from "../_helpers"`.
 *
 * Nothing here pins HOW a screen gets its data. Screens read the API through `src/api/client.ts`;
 * `renderApp` installs the fake API underneath it, so a test only sees HTTP-shaped calls.
 */
import type {
  ActivityItem,
  ApiErrorCode,
  Approval,
  ChildDetail,
  CoachTeamDetail,
  LookupResponse,
  MeResponse,
  MyTeamsResponse,
  NoticeItem,
  RoleDefinition,
} from "@sm/contracts";
import type { QueryClient } from "@tanstack/react-query";
import type { ReactElement } from "react";
import type { TestInstance } from "test-renderer";
import type { AdminWorld } from "./fake-api/admin";
import type { ClubsWorld } from "./fake-api/clubs";
import type { EmergencyWorld } from "./fake-api/emergency";
import type { FamilyWorld } from "./fake-api/family-events";

/** One look, light only (027). */
export type Scheme = "light";
/** phone = 390 pt wide (iPhone 15); ipad = 820 pt wide (centred one column, `layout.maxContentWidth`). */
export type Viewport = "phone" | "ipad";
export interface Variant {
  scheme: Scheme;
  viewport: Viewport;
  /** e.g. "light/phone"; used as the test title suffix. */
  label: string;
}
/** `render.tsx` also exports `createFakeDevice(): FakeDevice` (the default device `renderApp` uses; tests flip flags on it before rendering).
 * `render.tsx` exports `VARIANTS: readonly Variant[]` = light x phone/ipad (2 entries). */

/* ----------------------------------------------------------------------------------------- *
 * Fake API (contracts/api.md). Stateful: POST /v1/children adds to the caller's children, etc.
 * ----------------------------------------------------------------------------------------- */

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface FakeCall {
  method: HttpMethod;
  /** Path with query string, ids filled in, e.g. `/v1/children/<id>/invites`. Never a full URL. */
  path: string;
  /** Parsed JSON body, or undefined. */
  body?: unknown;
}

/** An error response in the contracts/api.md shape, or a transport failure (offline). */
export type FakeFailure =
  | { status: number; code: ApiErrorCode; fields?: Record<string, string> }
  | "network";

/** Everything the signed-in caller (the "me" of a test) can see. */
export interface FakeWorld {
  me: MeResponse;
  /** Children the caller is an active guardian of (full detail; the list endpoint is derived). */
  children: ChildDetail[];
  /** Per-child activity, newest first. */
  activity: Record<string, ActivityItem[]>;
  /** The caller's notices, newest first. */
  notices: NoticeItem[];
  /** `POST /v1/invites/lookup` by raw token. Unlisted tokens answer `{ state: "invalid" }`. */
  lookups: Record<string, LookupResponse>;
  /** The child `POST /v1/invites/accept` answers for a `valid` token (025; default: the first child, else a fixed id). */
  acceptChildId?: string;
  /** 051: our check of a club, by org id, over whatever its read says. */
  approvals?: Record<string, Approval>;
  /** 002: orgs the caller administers, org activity and admin-invite lookups (`fake-api/admin.ts`). */
  admin?: AdminWorld;
  /** 006: role definitions (`GET /v1/roles`; retired ones included). Absent: none. (`fake-api/staff.ts`) */
  roles?: RoleDefinition[];
  /** 006: the caller's own teams and each team's coach view (`GET /v1/teams`, `GET /v1/teams/{id}`; `fake-api/coach.ts`). */
  coach?: { teams: MyTeamsResponse; details: Record<string, CoachTeamDetail> };
  /** 015: the events of the caller's children's teams (`GET /v1/family/events`; `fake-api/family-events.ts`). Absent: none. */
  family?: FamilyWorld;
  /** 046: public clubs and leagues, and the admin's listing settings (`fake-api/clubs.ts`). Absent: every read 404s. */
  clubs?: ClubsWorld;
  /** 048: the coach's emergency details and the openings received (`fake-api/emergency.ts`). Absent: no team. */
  emergency?: EmergencyWorld;
}

export interface FakeApi {
  /** Every request the screen made, in order. */
  readonly calls: readonly FakeCall[];
  /** Calls whose path matches (string = exact path without query; RegExp = tested on path). */
  callsTo(method: HttpMethod, path: string | RegExp): FakeCall[];
  /** Replace parts of the world. Unspecified parts keep their previous value. */
  seed(world: Partial<FakeWorld>): void;
  /** Make the next `times` (default 1; Infinity = all) matching requests fail. */
  fail(method: HttpMethod, path: string | RegExp, failure: FakeFailure, times?: number): void;
  /** While true every request fails as a transport error (airplane mode). */
  setOffline(offline: boolean): void;
  /** Supabase Auth stand-in for the sign-in screens and sign-out. */
  readonly auth: FakeAuth;
}

export interface FakeAuth {
  /** True after a successful verify, false after sign-out. Starts true unless the test says otherwise. */
  signedIn: boolean;
  /** The signed-in adult's id (the session's user id). Starts as Alice's; change it to sign in as another adult. */
  adultId: string;
  /**
   * 048: how renewing the sign-in goes. "ok" (default). "no_connection": the stored sign-in has expired and cannot be
   * renewed; like auth-js, `getSession` answers after `renewalDelayMs` with no session and a retryable error, and keeps what is
   * stored. "ended": the session is over.
   */
  renewal: "ok" | "no_connection" | "ended";
  renewalDelayMs: number;
  /** 048: the connection came back and the stored sign-in was renewed (TOKEN_REFRESHED). */
  reconnect(): void;
  /** 048: the server ended the session while the app ran (SIGNED_OUT without the app asking). */
  endSession(): void;
  /** `signInWithOtp` calls (the email address). */
  readonly otpRequests: ReadonlyArray<{ email: string }>;
  /** `verifyOtp({ email, token, type: "email" })` calls. */
  readonly verifications: ReadonlyArray<{ email: string; token: string }>;
  /** Make the next verify fail like Supabase: wrong code, expired code, or HTTP 429. */
  failNextVerify(kind: "invalid" | "expired" | "rate_limited"): void;
  /** Make the next send fail: 429 over_email_send_rate_limit or a transport error. */
  failNextSend(kind: "rate_limited" | "network"): void;
  /** `signOut({ scope })` calls. */
  readonly signOuts: ReadonlyArray<"local" | "global">;
  /** True once the account for this email was deleted (POST /v1/me/age-declined answered 204). */
  readonly accountDeleted: boolean;
}

/** `fake-api/index.ts` exports `createFakeApi(): FakeApi`. */

/* ----------------------------------------------------------------------------------------- *
 * Fake device: everything native the screens touch.
 * ----------------------------------------------------------------------------------------- */

export interface FakeDevice {
  /** expo-secure-store. Keys used by this slice: `biometricEnabled.<adultId>` ("true" | "false"), `onboarded.<adultId>`, `pendingInvite`. */
  secureStore: {
    get(key: string): string | null;
    set(key: string, value: string): void;
    keys(): string[];
  };
  /** expo-local-authentication. */
  biometrics: {
    hasHardware: boolean;
    enrolled: boolean;
    /** Results for successive authenticateAsync calls; when empty, the next call succeeds. */
    queue: Array<{ success: true } | { success: false; error: string }>;
    /** Every authenticateAsync call's options (promptMessage etc.). */
    readonly prompts: ReadonlyArray<{ promptMessage?: string; disableDeviceFallback?: boolean }>;
  };
  /** expo-notifications. */
  push: {
    permission: "undetermined" | "granted" | "denied";
    /** What the OS answers when the app asks (default "granted"). */
    onRequest: "granted" | "denied";
    /** Times the app asked the OS for notification permission. */
    readonly permissionRequests: number;
    token: string;
  };
  /** react-native Share.share. */
  share: { readonly calls: ReadonlyArray<{ message: string }> };
  /** expo-clipboard. */
  clipboard: { text: string | null };
  /** react-native AppState. `emit` fires change listeners. */
  appState: {
    current: "active" | "inactive" | "background";
    emit(next: "active" | "inactive" | "background"): void;
  };
  /** Date.now() stand-in used by the lock gate; the reducer is pure but the gate reads a clock. */
  clock: { now(): number; advance(ms: number): void };
  /** Stable per-install id used in PUT/DELETE /v1/push-registrations/{installationId}. */
  installationId: string;
}

/* ----------------------------------------------------------------------------------------- *
 * renderApp
 * ----------------------------------------------------------------------------------------- */

export interface RenderAppOptions {
  scheme?: Scheme;
  viewport?: Viewport;
  /** Expo Router params for the screen (`useLocalSearchParams`), e.g. `{ childId }`. */
  params?: Record<string, string>;
  /** Defaults to a fresh `createFakeApi()` with an empty world and a signed-in adult with a profile. */
  api?: FakeApi;
  /** Defaults to a fresh fake device (granted push, enrolled biometrics, empty secure store). */
  device?: FakeDevice;
  /** Font scale for Dynamic Type tests (default 1). */
  fontScale?: number;
}

/** A navigation attempt recorded from `useRouter()` (expo-router mocked by renderApp). */
export interface RouterSpy {
  readonly calls: ReadonlyArray<{
    method: "push" | "replace" | "navigate" | "dismissTo" | "back" | "dismiss" | "dismissAll";
    href: string | null;
    /** `navigate`/`replace(href, { withAnchor: true })` or `<Redirect withAnchor>`: the stack's initial route is put under the page. */
    withAnchor?: true;
  }>;
  /**
   * The last href passed to push/replace/navigate/dismissTo, normalised to `pathname?query` with dynamic
   * segments filled in (`{ pathname: "/(tabs)/kids/[childId]", params: { childId: "x" } }` becomes
   * `/(tabs)/kids/x`). null when none. Tests match it with a RegExp on the meaningful part only.
   */
  lastHref(): string | null;
  /** All hrefs, in order. */
  hrefs(): string[];
  /** True if back() or dismiss() was called. */
  wentBack(): boolean;
}

/**
 * Simulates the navigator's "user is leaving" event for `usePreventRemove`. When the screen has
 * registered a prevent handler (dirty form), the handler runs with `{ data: { action }, repeat }`
 * and the removal is held; otherwise the removal goes through and `left` becomes true. A handler
 * calling `repeat()` completes the removal.
 */
export interface NavSim {
  /** `actionType` is the navigation action behind the removal: "GO_BACK" (default; header Back, Android back), "POP" (iOS swipe), "POP_TO" (dismissTo)... */
  requestBack(actionType?: string): Promise<void>;
  /** True once a removal went through (no handler, or the handler called repeat()). */
  readonly left: boolean;
  /** Simulates leaving the screen and coming back to it by Back: `useFocusEffect` callbacks run again. */
  refocus(): Promise<void>;
}

/** Which element got accessibility focus / the keyboard (from the initial-focus hook). */
export interface FocusSpy {
  /** testID of the element that last received `AccessibilityInfo.setAccessibilityFocus`, or null. */
  testID(): string | null;
  /** True if a TextInput's `.focus()` was called on that element (keyboard raised). */
  keyboardRaised(): boolean;
  /** All testIDs that received focus, in order. */
  history(): string[];
}

export interface RenderedApp {
  /** The RNTL render result: queries, `unmount`, `rerender`, `toJSON`. */
  view: Awaited<ReturnType<typeof import("@testing-library/react-native").render>>;
  api: FakeApi;
  auth: FakeAuth;
  device: FakeDevice;
  router: RouterSpy;
  nav: NavSim;
  focus: FocusSpy;
  /** Strings passed to `AccessibilityInfo.announceForAccessibility`, in order. */
  announcements: string[];
  queryClient: QueryClient;
  /** Convenience: `view.getByTestId(id)`. */
  byTestId(id: string): TestInstance;
  queryByTestId(id: string): TestInstance | null;
  /** Wait until no request is in flight and the UI settled (promises flushed). */
  settle(): Promise<void>;
}

/**
 * `renderApp(<Screen />, options)` (render.tsx): wraps the element in the ThemeProvider (scheme),
 * a window of the viewport width, QueryClient (networkMode online, retry per plan), the fake API,
 * the fake device and mocked expo-router, then settles. Screens are default exports of the Expo
 * Router files, e.g. `import Kids from "@/app/(tabs)/kids/index"`.
 */
export type RenderApp = (element: ReactElement, options?: RenderAppOptions) => Promise<RenderedApp>;

/**
 * `expectAccessible(rendered)` (a11y.ts): fails when any of these is violated in the rendered
 * tree: an interactive element (button, link, switch, checkbox, radio, text field) without an
 * accessible name; an interactive element without `accessibilityRole` (or `role`); an interactive
 * element smaller than 44 x 44 pt (minHeight/minWidth or hitSlop reaching it); `allowFontScaling={false}`
 * or `maxFontSizeMultiplier` below 2; an image without a label or `accessible={false}`; a screen
 * with no heading (`accessibilityRole="header"`); an error text not announced (role alert or
 * `accessibilityLiveRegion`). Colour contrast is covered by packages/theme tests.
 */
export type ExpectAccessible = (rendered: RenderedApp) => Promise<void>;
