import {
  AcceptResponse,
  type AcceptTermsRequest,
  ActivityResponse,
  type ApiErrorCode,
  ApiErrorSchema,
  ChildDetail,
  ChildrenListResponse,
  type CreateChildRequest,
  CreateChildResponse,
  type CreateInviteRequest,
  CreateInviteResponse,
  type CreateProfileRequest,
  type EditConflict,
  type HandOffRequest,
  LookupResponse,
  MeResponse,
  NoticeItem,
  NoticesResponse,
  ProfileResponse,
  type PutPushRegistrationRequest,
  type RecordConsentRequest,
  ReshareResponse,
  type UpdateChildRequest,
  type UpdateMeRequest,
} from "@sm/contracts";
import { isAuthRetryableFetchError } from "@supabase/supabase-js";
import { getAccessToken, refreshAccessToken, sessionExpired } from "@/auth/session";
import { getConfig } from "@/config";

/** `EditConflict` whose `current` may be absent (007's staff removals). */
export type ApiConflict = Omit<EditConflict, "current"> & {
  current?: EditConflict["current"] | undefined;
};

/** The API answered with an error (contracts/api.md "Errors"). */
export class ApiError extends Error {
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly fields: Record<string, string> | undefined;
  /** Set on a 404 for a path under `/v1/children/{childId}`. */
  readonly childId: string | null;
  /**
   * Set on `409 edit_conflict`: who changed it, when, and (season and team edits only) the current season (contracts/api.md,
   * FR-014). The two staff removals (007) send no `current`: their callers refetch.
   */
  readonly conflict: ApiConflict | undefined;
  /** Set on `409 division_not_empty`: how many teams (archived included) the division holds. */
  readonly teamCount: number | undefined;
  /** Set on `409 team_has_staff`: how many staff and open staff invites the team holds. */
  readonly staffCount: number | undefined;
  /** Set on `409 division_has_registrations`: how many registrations the division holds. */
  readonly registrationCount: number | undefined;
  /** Set on `409 team_has_players`: how many players the team holds. */
  readonly playerCount: number | undefined;
  /** Set on `409 team_has_events` / `season_events_outside`: how many events are in the way. */
  readonly eventCount: number | undefined;

  /** Set on `409 division_has_waitlist`: how many children are in the division's line. */
  readonly waitlistCount: number | undefined;

  constructor(
    status: number,
    code: ApiErrorCode,
    fields?: Record<string, string>,
    childId: string | null = null,
    conflict?: ApiConflict,
    teamCount?: number,
    staffCount?: number,
    registrationCount?: number,
    playerCount?: number,
    eventCount?: number,
    waitlistCount?: number,
  ) {
    super(`API ${status} ${code}`); // never any personal data
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fields = fields;
    this.childId = childId;
    this.conflict = conflict;
    this.teamCount = teamCount;
    this.staffCount = staffCount;
    this.registrationCount = registrationCount;
    this.playerCount = playerCount;
    this.eventCount = eventCount;
    this.waitlistCount = waitlistCount;
  }

  /** The conflict only when it carries `current`: what season and team edits re-render from. */
  get editConflict(): EditConflict | undefined {
    const c = this.conflict;
    return c?.current ? { ...c, current: c.current } : undefined;
  }
}

/** The request never got an answer (airplane mode, DNS, timeout). Show the offline banner. */
export class NetworkError extends Error {
  constructor() {
    super("Network request failed");
    this.name = "NetworkError";
  }
}

export const isNetworkError = (e: unknown): e is NetworkError => e instanceof NetworkError;
export const isApiError = (e: unknown, code?: ApiErrorCode): e is ApiError =>
  e instanceof ApiError && (code === undefined || e.code === code);

const CHILD_PATH = /^\/v1\/children\/([^/?]+)/;

function codeForStatus(status: number): ApiErrorCode {
  if (status === 401) return "unauthenticated";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  if (status >= 500) return "internal";
  return "bad_request";
}

/** A zod schema, structurally (the mobile app has no direct zod dependency). */
type ResponseSchema<T> = {
  safeParse(value: unknown): { success: true; data: T } | { success: false; error: ContractIssues };
};
type ContractIssues = { issues: ReadonlyArray<{ code: string; path: ReadonlyArray<PropertyKey> }> };

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
type RequestOptions<T = unknown> = {
  body?: unknown;
  /** A body sent as it is (a PDF), with its `Content-Type` in `headers`; `body` is then left out. */
  rawBody?: Uint8Array<ArrayBuffer>;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  /** The `@sm/contracts` schema of a 2xx body; checked in dev and test builds only (contracts/api.md). */
  response?: ResponseSchema<T>;
};

/** The API answered 2xx with a body that does not match its contract: dev/test builds only. */
export class ContractError extends Error {
  constructor(method: string, route: string, issues: ContractIssues) {
    // Paths and issue codes only: the values are personal data.
    const where = issues.issues.map(
      (i) => `${i.path.map(String).join(".") || "(root)"}: ${i.code}`,
    );
    super(`Response of ${method} ${route} does not match its contract: ${where.join("; ")}`);
    this.name = "ContractError";
  }
}

/** The route without its query string or ids, for error text. */
const routeOf = (path: string) => path.replace(/\?.*$/, "").replace(/[0-9a-f-]{36}/gi, ":id");

async function send(
  method: Method,
  path: string,
  token: string | null,
  opts: RequestOptions<unknown>,
) {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  Object.assign(headers, opts.headers);
  const body = opts.body !== undefined ? JSON.stringify(opts.body) : opts.rawBody;
  try {
    return await fetch(`${getConfig().apiBaseUrl}${path}`, {
      method,
      headers,
      ...(body !== undefined ? { body } : null),
      ...(opts.signal ? { signal: opts.signal } : null),
    });
  } catch (cause) {
    if (opts.signal?.aborted) throw cause;
    throw new NetworkError();
  }
}

/**
 * One request's 2xx response. Adds the bearer token; on 401 refreshes the session once and retries; a second 401 signs
 * out locally. Non-2xx answers become `ApiError`, transport failures `NetworkError`.
 */
async function authorised(method: Method, path: string, opts: RequestOptions<unknown>) {
  let res = await send(method, path, await getAccessToken(), opts);
  if (res.status === 401) {
    const token = await refreshAccessToken().catch((error: unknown) => {
      // No connection to renew with: not an ended session, so no sign-out.
      if (isAuthRetryableFetchError(error)) throw new NetworkError();
      throw error;
    });
    if (token) res = await send(method, path, token, opts);
    if (res.status === 401) {
      await sessionExpired();
      throw new ApiError(401, "unauthenticated");
    }
  }
  if (res.ok) return res;
  let code = codeForStatus(res.status);
  let fields: Record<string, string> | undefined;
  let conflict: ApiConflict | undefined;
  let teamCount: number | undefined;
  let staffCount: number | undefined;
  let registrationCount: number | undefined;
  let playerCount: number | undefined;
  let eventCount: number | undefined;
  let waitlistCount: number | undefined;
  try {
    const parsed = ApiErrorSchema.safeParse(await res.json());
    if (parsed.success) {
      code = parsed.data.error.code;
      fields = parsed.data.error.fields;
      const c = parsed.data.error.conflict;
      // `changedAt` is null when the server doesn't know when (a chat edit conflict): the banners read "a moment ago", as for a conflict with no body.
      conflict = c && { ...c, changedAt: c.changedAt ?? new Date().toISOString() };
      teamCount = parsed.data.error.teamCount;
      staffCount = parsed.data.error.staffCount;
      registrationCount = parsed.data.error.registrationCount;
      playerCount = parsed.data.error.playerCount;
      eventCount = parsed.data.error.eventCount;
      waitlistCount = parsed.data.error.waitlistCount;
    }
  } catch {
    // not JSON: keep the status-derived code
  }
  const childId = res.status === 404 ? (CHILD_PATH.exec(path)?.[1] ?? null) : null;
  throw new ApiError(
    res.status,
    code,
    fields,
    childId,
    conflict,
    teamCount,
    staffCount,
    registrationCount,
    playerCount,
    eventCount,
    waitlistCount,
  );
}

/** A JSON request; see `authorised` for the sign-in and error handling. */
export async function request<T = void>(
  method: Method,
  path: string,
  opts: RequestOptions<T> = {},
): Promise<T> {
  const res = await authorised(method, path, opts);
  if (res.status === 204) return undefined as T;
  const body: unknown = await res.json();
  if (__DEV__ && opts.response) {
    const checked = opts.response.safeParse(body);
    if (!checked.success) throw new ContractError(method, routeOf(path), checked.error);
  }
  return body as T;
}

/** A file's bytes (049: a PDF), with the same sign-in and error handling as `request`. */
export async function requestBytes(
  method: Method,
  path: string,
  opts: Pick<RequestOptions, "body" | "signal"> = {},
): Promise<Uint8Array> {
  const res = await authorised(method, path, opts);
  try {
    return new Uint8Array(await res.arrayBuffer());
  } catch {
    // The connection was lost while the file was still arriving.
    throw new NetworkError();
  }
}

const enc = encodeURIComponent;

/** One typed endpoint: `request` with the contract schema of its 2xx body. */
const call = <T>(
  response: ResponseSchema<T>,
  method: Method,
  path: string,
  body?: unknown,
): Promise<T> => request<T>(method, path, { ...(body !== undefined ? { body } : null), response });

/** Typed endpoints (contracts/api.md). Screens call these through TanStack Query. */
export const api = {
  me: () => call(MeResponse, "GET", "/v1/me"),
  createProfile: (body: CreateProfileRequest) =>
    call(ProfileResponse, "POST", "/v1/me/profile", body),
  updateMe: (body: UpdateMeRequest) => call(ProfileResponse, "PATCH", "/v1/me", body),
  ageDeclined: () => request("POST", "/v1/me/age-declined"),
  acceptTerms: (body: AcceptTermsRequest) => request("POST", "/v1/me/terms-acceptance", { body }),

  listChildren: () => call(ChildrenListResponse, "GET", "/v1/children"),
  createChild: (body: CreateChildRequest) =>
    call(CreateChildResponse, "POST", "/v1/children", body),
  getChild: (childId: string) => call(ChildDetail, "GET", `/v1/children/${enc(childId)}`),
  updateChild: (childId: string, body: UpdateChildRequest) =>
    call(ChildDetail, "PATCH", `/v1/children/${enc(childId)}`, body),
  childActivity: (childId: string, cursor?: string) =>
    call(
      ActivityResponse,
      "GET",
      `/v1/children/${enc(childId)}/activity${cursor ? `?cursor=${enc(cursor)}` : ""}`,
    ),

  createInvite: (childId: string, body: CreateInviteRequest) =>
    call(CreateInviteResponse, "POST", `/v1/children/${enc(childId)}/invites`, body),
  reshareInvite: (inviteId: string) =>
    call(ReshareResponse, "POST", `/v1/invites/${enc(inviteId)}/reshare`),
  revokeInvite: (inviteId: string) => request("POST", `/v1/invites/${enc(inviteId)}/revoke`),
  lookupInvite: (token: string) => call(LookupResponse, "POST", "/v1/invites/lookup", { token }),
  acceptInvite: (token: string) => call(AcceptResponse, "POST", "/v1/invites/accept", { token }),
  declineInvite: (token: string) => request("POST", "/v1/invites/decline", { body: { token } }),

  removeGuardian: (childId: string, guardianshipId: string) =>
    request("POST", `/v1/children/${enc(childId)}/guardians/${enc(guardianshipId)}/remove`),
  leaveChild: (childId: string) => request("POST", `/v1/children/${enc(childId)}/leave`),
  handOff: (childId: string, body: HandOffRequest) =>
    call(ChildDetail, "POST", `/v1/children/${enc(childId)}/hand-off`, body),

  notices: (cursor?: string) =>
    call(NoticesResponse, "GET", `/v1/notices${cursor ? `?cursor=${enc(cursor)}` : ""}`),
  notice: (noticeId: string) => call(NoticeItem, "GET", `/v1/notices/${enc(noticeId)}`),
  markNoticeRead: (noticeId: string) => request("POST", `/v1/notices/${enc(noticeId)}/read`),

  putPushRegistration: (installationId: string, body: PutPushRegistrationRequest) =>
    request("PUT", `/v1/push-registrations/${enc(installationId)}`, { body }),
  deletePushRegistration: (installationId: string, optOut: boolean) =>
    request("DELETE", `/v1/push-registrations/${enc(installationId)}?optOut=${optOut}`),
  deleteAllPushRegistrations: () => request("DELETE", "/v1/push-registrations"),
  recordConsent: (body: RecordConsentRequest) => request("POST", "/v1/consent", { body }),
};
