/**
 * T025 log redaction (FR-029, contracts/api.md "Logging"). Tests-first: the middleware does not exist yet.
 *
 * Interfaces these tests pin:
 *   src/middleware/request-id.ts : requestId(): MiddlewareHandler   (sets c.get("requestId"), header X-Request-Id)
 *   src/middleware/logging.ts    : requestLogger({ write: (line: string) => void }): MiddlewareHandler
 *     writes ONE JSON line per request with exactly the allowlist: requestId, method, route (the PATTERN, e.g.
 *     /v1/children/:childId), status, durationMs, adultId (read from c.get("adultId")), error.code (from c.get("errorCode")),
 *     plus the logger's own level/time/msg/pid/hostname. Never bodies, headers, query strings or raw paths.
 * The same property is re-checked against every real route in integration/me.test.ts (captured app logs).
 */
import { Hono } from "hono";
import { describe, expect, it } from "vitest";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";
import { createLogger, requestLogger } from "../../src/middleware/logging.js";
import { createRateLimiter } from "../../src/middleware/rate-limit.js";
import { requestId } from "../../src/middleware/request-id.js";

const PERSONAL = [
  "Jane",
  "Doe",
  "jane.doe@example.test",
  "+14155550123",
  "2016-04-02",
  "Bearer secret-token-xyz",
  "sekrit-invite-token-0123456789abcdefghijklmnopqrs",
];
const CHILD_ID = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const ALLOWED = new Set([
  "requestId",
  "method",
  "route",
  "status",
  "durationMs",
  "adultId",
  "error",
  "level",
  "time",
  "msg",
  "pid",
  "hostname",
]);

function build(lines: string[]) {
  const app = new Hono<{ Variables: { adultId: string; errorCode: string } }>();
  app.use("*", requestId());
  app.use("*", requestLogger({ write: (l: string) => lines.push(l) }));
  app.get("/v1/children/:childId", (c) => {
    c.set("adultId", "9d3b2a7c-0000-4000-8000-000000000001");
    return c.json({ ok: true });
  });
  app.post("/v1/invites/accept", (c) => {
    c.set("errorCode", "invite_invalid");
    return c.json({ error: { code: "invite_invalid", message: "x" } }, 410);
  });
  return app;
}

describe("log redaction [FR-029]", () => {
  it("logs the route pattern and the allowlisted fields only", async () => {
    const lines: string[] = [];
    const app = build(lines);
    const res = await app.request(
      `/v1/children/${CHILD_ID}?name=Jane%20Doe&email=jane.doe@example.test`,
      {
        headers: { Authorization: "Bearer secret-token-xyz", "X-Custom": "Jane Doe" },
      },
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("X-Request-Id")).toMatch(/^[0-9a-f-]{36}$/);
    expect(lines.length).toBe(1);
    const entry = JSON.parse(lines[0] as string) as Record<string, unknown>;
    expect(entry.route).toBe("/v1/children/:childId");
    expect(entry.method).toBe("GET");
    expect(entry.status).toBe(200);
    expect(typeof entry.durationMs).toBe("number");
    expect(entry.requestId).toBe(res.headers.get("X-Request-Id"));
    expect(entry.adultId).toBe("9d3b2a7c-0000-4000-8000-000000000001");
    for (const key of Object.keys(entry))
      expect(ALLOWED.has(key), `unexpected log field ${key}`).toBe(true);
    const text = lines.join("\n");
    for (const secret of PERSONAL) expect(text).not.toContain(secret);
    expect(text).not.toContain(CHILD_ID);
    expect(text).not.toContain("?");
  });

  it("never logs a request body, even for an error response, and records error.code", async () => {
    const lines: string[] = [];
    const app = build(lines);
    const res = await app.request("/v1/invites/accept", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        token: PERSONAL[6],
        firstName: "Jane",
        lastName: "Doe",
        dateOfBirth: "2016-04-02",
        phone: "+14155550123",
      }),
    });
    expect(res.status).toBe(410);
    const entry = JSON.parse(lines[0] as string) as { error?: { code?: string }; route: string };
    expect(entry.route).toBe("/v1/invites/accept");
    expect(entry.error?.code).toBe("invite_invalid");
    for (const secret of PERSONAL) expect(lines.join("\n")).not.toContain(secret);
  });

  it("writes one line per request and a fresh request id each time", async () => {
    const lines: string[] = [];
    const app = build(lines);
    await app.request(`/v1/children/${CHILD_ID}`);
    await app.request(`/v1/children/${CHILD_ID}`);
    const ids = lines.map((l) => (JSON.parse(l) as { requestId: string }).requestId);
    expect(ids.length).toBe(2);
    expect(new Set(ids).size).toBe(2);
  });
});

/**
 * 002 [FR-025, contracts/api.md "Logging"]: every new route is driven with marker values (codes, tokens, credentials,
 * names, contacts) and none may reach the captured output; each line keeps to the allowlist. The database is a stub
 * that always fails, so every route must be mounted (its pattern is logged, not "unmatched") and fail the same way. The paths with a real
 * gotrue and real data are re-checked in integration/mfa-enroll.test.ts and mfa-verify.test.ts.
 */
const M = {
  token: "sekrit-admin-invite-token-0123456789abcdefghijk",
  totp: "424242",
  factor: "7c1d2a4e-5b6d-4e8f-9a0b-aaaaaaaaaaaa",
  challenge: "7c1d2a4e-5b6d-4e8f-9a0b-bbbbbbbbbbbb",
  credential: "marker-credential-id-QWERTYUIOP",
  signature: "marker-signature-ASDFGHJKL",
  name: "Marker Mcperson",
  email: "marker.mcperson@example.test",
  phone: "+14155550177",
  cursor: "marker-cursor-ZXCVBNM",
  bearer: "marker-bearer-secret-xyz",
};
const ORG = "3f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6b";
const INV = "4f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6c";
const MEM = "5f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6d";
const SEASON = "6f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6e";
const DIVISION = "7f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6f";
const TEAM = "8f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a70";
const ADULT = "9f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a71";
const ASSIGNMENT = "af1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a72";
const TEAM_NAME = "Marker Team Name";
const SEASON_NAME = "Marker Season Name";
const DIVISION_NAME = "Marker Division Name";
const seasonFields = {
  name: SEASON_NAME,
  sport: "tackle_football",
  startDate: "2027-08-03",
  endDate: "2027-11-14",
  ageAsOf: "2027-09-01",
};
const divisionFields = {
  name: DIVISION_NAME,
  basis: "grade",
  rangeFrom: 3,
  rangeTo: 4,
  weightLimitLb: 100,
};
const SEASONS = `/v1/admin/orgs/${ORG}/seasons`;
const TEAM_STAFF = `${SEASONS}/${SEASON}/teams/${TEAM}/staff`;
const code = { factorId: M.factor, challengeId: M.challenge, code: M.totp };
const passkey = (type: "create" | "request") => ({
  factorId: M.factor,
  challengeId: M.challenge,
  passkey: {
    type,
    credential: {
      id: M.credential,
      rawId: M.credential,
      type: "public-key",
      response:
        type === "create"
          ? { clientDataJSON: M.signature, attestationObject: M.signature }
          : { clientDataJSON: M.signature, authenticatorData: M.signature, signature: M.signature },
      clientExtensionResults: {},
    },
  },
});
const ROUTES: [method: string, path: string, body?: unknown][] = [
  ["GET", "/v1/mfa"],
  ["POST", "/v1/mfa/enroll", { kind: "totp" }],
  ["POST", "/v1/mfa/challenge"],
  ["POST", "/v1/mfa/verify", code],
  ["POST", "/v1/mfa/verify", passkey("create")],
  ["POST", "/v1/mfa/verify", passkey("request")],
  ["POST", "/v1/admin-invites/lookup", { token: M.token }],
  ["POST", "/v1/admin-invites/accept", { token: M.token }],
  ["POST", "/v1/admin-invites/decline", { token: M.token }],
  ["GET", "/v1/admin/orgs"],
  ["GET", `/v1/admin/orgs/${ORG}`],
  ["GET", `/v1/admin/orgs/${ORG}/activity?cursor=${M.cursor}&limit=5`],
  [
    "POST",
    `/v1/admin/orgs/${ORG}/invites`,
    { inviteeName: M.name, contact: { kind: "email", value: M.email } },
  ],
  [
    "POST",
    `/v1/admin/orgs/${ORG}/invites`,
    { inviteeName: M.name, contact: { kind: "phone", value: M.phone } },
  ],
  ["POST", `/v1/admin/invites/${INV}/reshare`],
  ["POST", `/v1/admin/invites/${INV}/revoke`],
  ["GET", `/v1/admin/invites/${INV}/acceptance`],
  ["POST", `/v1/admin/invites/${INV}/confirm`],
  ["POST", `/v1/admin/invites/${INV}/reject`],
  ["GET", `/v1/admin/orgs/${ORG}/admins/${MEM}`],
  ["POST", `/v1/admin/orgs/${ORG}/admins/${MEM}/remove`],
  ["POST", `/v1/admin/orgs/${ORG}/admins/${MEM}/reset-mfa`],
  ["POST", `/v1/admin/orgs/${ORG}/leave`],
  ["GET", `${SEASONS}/archived`],
  ["GET", `${SEASONS}/copy-sources`],
  ["POST", SEASONS, { ...seasonFields, id: SEASON, copyFromSeasonId: null }],
  ["GET", `${SEASONS}/${SEASON}`],
  ["PATCH", `${SEASONS}/${SEASON}`, { ...seasonFields, expectedVersion: 1 }],
  ["POST", `${SEASONS}/${SEASON}/archive`, { expectedVersion: 1 }],
  ["POST", `${SEASONS}/${SEASON}/restore`, { expectedVersion: 1 }],
  ["POST", `${SEASONS}/${SEASON}/delete`, { expectedVersion: 1 }],
  ["POST", `${SEASONS}/${SEASON}/divisions`, { ...divisionFields, id: DIVISION }],
  [
    "PATCH",
    `${SEASONS}/${SEASON}/divisions/${DIVISION}`,
    { ...divisionFields, expectedVersion: 1 },
  ],
  ["POST", `${SEASONS}/${SEASON}/divisions/${DIVISION}/remove`, { expectedVersion: 1 }],
  ["POST", `${SEASONS}/${SEASON}/divisions/${DIVISION}/teams`, { id: TEAM, name: TEAM_NAME }],
  [
    "PATCH",
    `${SEASONS}/${SEASON}/teams/${TEAM}`,
    { expectedVersion: 1, name: TEAM_NAME, divisionId: DIVISION },
  ],
  ["POST", `${SEASONS}/${SEASON}/teams/${TEAM}/archive`, { expectedVersion: 1 }],
  ["POST", `${SEASONS}/${SEASON}/teams/${TEAM}/restore`, { expectedVersion: 1 }],
  ["POST", `${SEASONS}/${SEASON}/teams/${TEAM}/delete`, { expectedVersion: 1 }],
  [
    "POST",
    "/v1/consent",
    {
      installationId: "6f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6e",
      channel: "push",
      purpose: "admin_notices",
      granted: true,
      consentWordingVersion: "push.admin_notices.v1",
    },
  ],
  // 006: staff and coach routes, and the staff-notices consent
  [
    "POST",
    "/v1/consent",
    {
      installationId: "6f1c2a4e-5b6d-4e8f-9a0b-1c2d3e4f5a6e",
      channel: "push",
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.invite.v1",
    },
  ],
  [
    "POST",
    `/v1/admin/orgs/${ORG}/invites`,
    {
      id: INV,
      inviteeName: M.name,
      contact: { kind: "email", value: M.email },
      roleKey: "marker_role",
      teamId: TEAM,
      position: "head",
    },
  ],
  ["POST", `/v1/admin/invites/${INV}/confirm`, { position: "assistant" }],
  ["GET", "/v1/roles"],
  ["GET", `/v1/admin/orgs/${ORG}/staff?seasonId=${SEASON}`],
  ["GET", `/v1/admin/orgs/${ORG}/people/${ADULT}`],
  [
    "POST",
    TEAM_STAFF,
    { id: ASSIGNMENT, adultId: ADULT, roleKey: "marker_role", position: "assistant" },
  ],
  [
    "POST",
    `${TEAM_STAFF}/${ASSIGNMENT}/position`,
    { expectedVersion: 1, position: "head", expectedHeadAssignmentId: null },
  ],
  ["POST", `${TEAM_STAFF}/${ASSIGNMENT}/remove`, { expectedVersion: 1 }],
  [
    "POST",
    `/v1/admin/orgs/${ORG}/memberships/${MEM}/remove-from-staff`,
    { expectedAssignmentIds: [ASSIGNMENT] },
  ],
  ["GET", "/v1/teams"],
  ["GET", `/v1/teams/${TEAM}`],
  ["POST", `/v1/teams/${TEAM}/step-down`, { assignmentId: ASSIGNMENT, expectedVersion: 1 }],
];

describe("log redaction on the 002 routes [FR-025]", () => {
  const lines: string[] = [];
  const write = (l: string) => void lines.push(l);
  const failing = () => {
    throw new Error("db down");
  };
  const app = createApp({
    config: loadConfig({
      NODE_ENV: "test",
      DATABASE_URL: "postgres://api_service:x@127.0.0.1:54322/postgres",
      SUPABASE_URL: "http://127.0.0.1:54321",
      SUPABASE_SECRET_KEY: "sb_secret_x",
      SUPABASE_PUBLISHABLE_KEY: "sb_publishable_x",
      WEBAUTHN_RP_ID: "links.example.invalid",
      WEBAUTHN_RP_ORIGINS: "https://links.example.invalid",
      LINKS_HOST: "links.example.invalid",
      APP_SCHEME: "sportsmgmt",
      APP_DISPLAY_NAME: "Sports",
      APPLE_TEAM_ID: "ABCDE12345",
      IOS_BUNDLE_ID: "com.example.sportsmgmt",
      ANDROID_PACKAGE: "com.example.sportsmgmt",
      ANDROID_SHA256_FINGERPRINTS: "00:11:22",
      PUSH_SENDER: "fake",
    }),
    sql: new Proxy(failing, { get: (_t, p) => (p === "then" ? undefined : failing) }) as never,
    verifyJwt: async () => ({
      sub: "9d3b2a7c-0000-4000-8000-000000000001",
      role: "authenticated",
      sessionId: "9d3b2a7c-0000-4000-8000-000000000002",
      aal: "aal2",
    }),
    limiter: createRateLimiter(),
    authAdmin: {} as never,
    kickDispatcher: () => {},
    logWrite: write,
    logger: createLogger({ write }, "debug"),
    payments: null,
  } as never);

  it("every new route is mounted, and nothing from the request reaches the log", async () => {
    for (const [method, path, body] of ROUTES) {
      const res = await app.request(path, {
        method,
        headers: {
          Authorization: `Bearer ${M.bearer}`,
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      expect(res.status, `${method} ${path}`).toBe(500);
      await res.text();
      // The auth, rate-limit and profile-gate middleware answer for any /v1 path, so mounting is proved by the logged
      // route pattern: an unmounted path logs "unmatched".
      const entry = JSON.parse(lines[lines.length - 1] as string) as { route: string };
      expect(entry.route, `${method} ${path} is mounted`).not.toBe("unmatched");
    }
    const text = lines.join("\n");
    expect(lines.length).toBeGreaterThanOrEqual(ROUTES.length);
    for (const marker of Object.values(M)) expect(text, marker).not.toContain(marker);
    for (const id of [ORG, INV, MEM, SEASON, DIVISION, TEAM, ADULT, ASSIGNMENT])
      expect(text).not.toContain(id);
    expect(text).not.toContain("marker_role");
    // 004: season and division names are not personal data, but request bodies are still never logged.
    for (const name of [SEASON_NAME, DIVISION_NAME, TEAM_NAME]) expect(text).not.toContain(name);
    const allowed = new Set([...ALLOWED, "v", "name", "upstream"]);
    for (const l of lines)
      for (const key of Object.keys(JSON.parse(l) as object))
        expect(allowed.has(key), `unexpected log field ${key}`).toBe(true);
  });

  it("logs the route PATTERN of each new route (never the ids in the path)", async () => {
    lines.length = 0;
    await app.request(`/v1/admin/orgs/${ORG}/admins/${MEM}/remove`, {
      method: "POST",
      headers: { Authorization: `Bearer ${M.bearer}` },
    });
    const entry = JSON.parse(lines[0] as string) as { route: string };
    expect(entry.route).toBe("/v1/admin/orgs/:orgId/admins/:membershipId/remove");
  });

  it("logs the route PATTERN of the season routes (004)", async () => {
    for (const [method, path, pattern] of [
      ["GET", `${SEASONS}/archived`, "/v1/admin/orgs/:orgId/seasons/archived"],
      ["GET", `${SEASONS}/copy-sources`, "/v1/admin/orgs/:orgId/seasons/copy-sources"],
      ["GET", `${SEASONS}/${SEASON}`, "/v1/admin/orgs/:orgId/seasons/:seasonId"],
      [
        "POST",
        `${SEASONS}/${SEASON}/divisions/${DIVISION}/remove`,
        "/v1/admin/orgs/:orgId/seasons/:seasonId/divisions/:divisionId/remove",
      ],
      [
        "POST",
        `${SEASONS}/${SEASON}/divisions/${DIVISION}/teams`,
        "/v1/admin/orgs/:orgId/seasons/:seasonId/divisions/:divisionId/teams",
      ],
      [
        "PATCH",
        `${SEASONS}/${SEASON}/teams/${TEAM}`,
        "/v1/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId",
      ],
      [
        "POST",
        `${SEASONS}/${SEASON}/teams/${TEAM}/delete`,
        "/v1/admin/orgs/:orgId/seasons/:seasonId/teams/:teamId/delete",
      ],
    ] as const) {
      lines.length = 0;
      await app.request(path, {
        method,
        headers: { Authorization: `Bearer ${M.bearer}`, "content-type": "application/json" },
        ...(method === "GET" ? {} : { body: JSON.stringify({ expectedVersion: 1 }) }),
      });
      expect((JSON.parse(lines[0] as string) as { route: string }).route).toBe(pattern);
    }
  });
});
