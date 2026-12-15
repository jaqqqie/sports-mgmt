/**
 * Other actors for the e2e runner (T035). Personas get real sessions through the Auth admin
 * `generateLink({type:'magiclink'})` and `verifyOtp({token_hash})` (research S1: no email, no `max_frequency`),
 * then call the API over HTTP like the phone does. Nothing here prints a key, a token or an address.
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { createSoftAuthenticator, type SoftAuthenticator, totpCode } from "@sm/test-authenticator";
import { createClient } from "@supabase/supabase-js";
import postgres from "postgres";

export interface StackEnv {
  apiUrl: string;
  dbUrl: string;
  secretKey: string;
  publishableKey: string;
  mailpitUrl: string;
}

export interface Reply<T = unknown> {
  status: number;
  body: T;
}

const authOptions = { auth: { persistSession: false, autoRefreshToken: false } } as const;
export const rand = (n: number) => randomBytes(n).toString("hex");
export const PHONE = "+14155552671";

function sessionIdOf(token: string): string {
  const payload = JSON.parse(
    Buffer.from(token.split(".")[1] as string, "base64url").toString("utf8"),
  );
  return String(payload.session_id);
}

export class Persona {
  constructor(
    readonly email: string,
    readonly userId: string,
    readonly firstName: string,
    readonly lastName: string,
    public token: string,
    private readonly apiBase: string,
  ) {}

  /** The persona's own software passkey, once `Harness.enrollPasskey` has run (a phone has its own). */
  authenticator?: SoftAuthenticator;

  get sessionId(): string {
    return sessionIdOf(this.token);
  }

  async call<T = unknown>(
    method: string,
    path: string,
    json?: unknown,
    token = this.token,
  ): Promise<Reply<T>> {
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;
    const init: RequestInit = { method, headers };
    if (json !== undefined) {
      headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(json);
    }
    const res = await fetch(new URL(path, this.apiBase), init);
    const text = await res.text();
    let body: unknown = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = text;
      }
    }
    return { status: res.status, body: body as T };
  }

  get<T = unknown>(path: string) {
    return this.call<T>("GET", path);
  }
  post<T = unknown>(path: string, json?: unknown) {
    return this.call<T>("POST", path, json);
  }
}

export class Harness {
  readonly admin;
  private readonly owner: postgres.Sql;

  constructor(
    private readonly stack: StackEnv,
    private readonly apiBase: string,
    ownerUrl: string,
  ) {
    this.admin = createClient(stack.apiUrl, stack.secretKey, authOptions);
    this.owner = postgres(ownerUrl, { max: 2, prepare: false, onnotice: () => {} });
  }

  async close(): Promise<void> {
    await this.owner.end({ timeout: 5 });
  }

  /** A unique `@example.test` address: the phone's own code request after a harness `generateLink` for the same address gets a 429 for 60 s (spike S1a). */
  email(label: string): string {
    return `${label.toLowerCase().replace(/[^a-z0-9-]/g, "-")}-${rand(3)}@example.test`;
  }

  /**
   * A new auth.sessions row for `email` (creates the user if missing). Returns the access token.
   * A second harness `generateLink` is not limited (spike S1a); the retry below only covers an unexpected 429
   * ("you can only request this after N seconds"). What the limit does hit is the phone's own `signInWithOtp` for
   * the same address within 60 s of a harness `generateLink`.
   */
  /** Milliseconds to wait before each new session. 0 locally; the hosted seed sets it so hosted gotrue's token-verification limit (30 per 5 min per IP) isn't hit. */
  paceMs = 0;

  async newSession(email: string): Promise<{ userId: string; accessToken: string }> {
    if (this.paceMs > 0) await new Promise((r) => setTimeout(r, this.paceMs));
    for (let attempt = 0; ; attempt++) {
      const link = await this.admin.auth.admin.generateLink({ type: "magiclink", email });
      const hash = link.data?.properties?.hashed_token;
      if (link.error && link.error.status === 429 && attempt < 3) {
        const wait = /after (\d+) second/.exec(link.error.message)?.[1];
        await new Promise((r) => setTimeout(r, (Number(wait ?? 60) + 2) * 1000));
        continue;
      }
      if (link.error || !hash) throw new Error("generateLink failed");
      const anon = createClient(this.stack.apiUrl, this.stack.publishableKey, authOptions);
      const v = await anon.auth.verifyOtp({ token_hash: hash, type: "email" });
      if (v.error?.status === 429 && attempt < 3) {
        await new Promise((r) => setTimeout(r, 62000));
        continue;
      }
      if (v.error || !v.data.session) throw new Error("verifyOtp failed");
      return { userId: v.data.session.user.id, accessToken: v.data.session.access_token };
    }
  }

  /**
   * A new harness session for `p`, replacing its token. Needed after the phone set up `p`'s first second-step factor:
   * gotrue then ends the adult's other sessions, the harness's included (a 401 on the next check). The new session has
   * not passed the second step, so admin routes of a role that needs it answer 403 `mfa_required`; non-admin routes
   * (`/v1/me`) and the "permission not held" 404 answer as usual.
   */
  async reSignIn(p: Persona): Promise<void> {
    p.token = (await this.newSession(p.email)).accessToken;
  }

  /** One random password per persona, set on first use; never logged, never leaves this process. */
  private readonly passwords = new Map<string, string>();

  /**
   * A fresh phone session for `p` by password grant (research S1: no email, no rate limit hit). Returns only the
   * refresh token, which the app's session link redeems; callers must not log it.
   */
  async phoneSession(p: Persona): Promise<{ refreshToken: string }> {
    if (p.authenticator)
      throw new Error(
        `phoneSession: ${p.email} is MFA-enrolled; a session link would end its aal2 session (setting the password deletes all sessions and the phone signs in at aal1)`,
      );
    let password = this.passwords.get(p.userId);
    if (!password) {
      password = `${rand(24)}Aa1!`;
      const u = await this.admin.auth.admin.updateUserById(p.userId, { password });
      if (u.error) throw new Error("setting the persona password failed");
      this.passwords.set(p.userId, password);
      // Setting the password deletes all of the persona's sessions (a 401 on the next API check), so sign it
      // back in for the harness's own token, apart from the phone's. This is aal1: fine for personas without MFA.
      const own = await createClient(
        this.stack.apiUrl,
        this.stack.publishableKey,
        authOptions,
      ).auth.signInWithPassword({
        email: p.email,
        password,
      });
      if (own.error || !own.data.session)
        throw new Error("password sign-in for the persona failed");
      p.token = own.data.session.access_token;
    }
    const anon = createClient(this.stack.apiUrl, this.stack.publishableKey, authOptions);
    const r = await anon.auth.signInWithPassword({ email: p.email, password });
    if (r.error || !r.data.session) throw new Error("password sign-in failed");
    return { refreshToken: r.data.session.refresh_token };
  }

  /** The e2e build's session link for `p` (tooling contract C1). Contains a live refresh token: never log it. */
  async sessionLink(p: Persona, opts: { lock?: boolean } = {}): Promise<string> {
    const { refreshToken } = await this.phoneSession(p);
    return `sportsmgmt://e2e/session?rt=${refreshToken}&uid=${p.userId}${opts.lock ? "&lock=1" : ""}`;
  }

  /** An adult with a profile (default) or without one. */
  async adult(
    email: string,
    name: { first: string; last: string },
    opts: { profile?: boolean } = {},
  ): Promise<Persona> {
    const s = await this.newSession(email);
    const p = new Persona(email, s.userId, name.first, name.last, s.accessToken, this.apiBase);
    if (opts.profile !== false) {
      const r = await p.post("/v1/me/profile", {
        firstName: name.first,
        lastName: name.last,
        phone: PHONE,
        isAdult: true,
        ageAttestationVersion: "age18.v1",
      });
      if (r.status !== 201) throw new Error(`profile setup answered ${r.status}`);
    }
    return p;
  }

  /** A persona for an address that signed up on the phone (the user exists; the profile was made in the UI). */
  async existing(email: string, name: { first: string; last: string }): Promise<Persona> {
    const s = await this.newSession(email);
    return new Persona(email, s.userId, name.first, name.last, s.accessToken, this.apiBase);
  }

  async createChild(
    p: Persona,
    name = { first: "Sam", last: "Rivera" },
    dob = "2016-04-02",
  ): Promise<{ id: string }> {
    const r = await p.post("/v1/children", {
      firstName: name.first,
      lastName: name.last,
      dateOfBirth: dob,
      myRelationship: "mother",
    });
    if (r.status !== 201) throw new Error(`createChild answered ${r.status}`);
    return { id: (r.body as { child: { id: string } }).child.id };
  }

  async invite(
    managing: Persona,
    childId: string,
    opts: { name?: string; relationship?: string; email?: string } = {},
  ): Promise<{ inviteId: string; url: string }> {
    const r = await managing.post<{ invite: { inviteId: string }; inviteUrl: string }>(
      `/v1/children/${childId}/invites`,
      {
        inviteeName: opts.name ?? "Carlos Mendez",
        relationship: opts.relationship ?? "grandparent",
        contact: { kind: "email", value: opts.email ?? "carlos.invited@example.test" },
      },
    );
    if (r.status !== 201) throw new Error(`create invite answered ${r.status}`);
    return { inviteId: r.body.invite.inviteId, url: r.body.inviteUrl };
  }

  tokenOf(customUrl: string): string {
    const m = /#t=([A-Za-z0-9_-]+)$/.exec(customUrl);
    if (!m) throw new Error("invite url has no token");
    return m[1] as string;
  }

  /** The invitee `guardian` accepts, then the managing guardian confirms: `guardian` is now a guardian. */
  async addGuardian(
    managing: Persona,
    childId: string,
    guardian: Persona,
    relationship = "parent",
  ): Promise<void> {
    const inv = await this.invite(managing, childId, {
      relationship,
      email: guardian.email,
      name: `${guardian.firstName} ${guardian.lastName}`,
    });
    const a = await guardian.post("/v1/invites/accept", { token: this.tokenOf(inv.url) });
    if (a.status !== 200) throw new Error(`accept answered ${a.status}`);
    const c = await managing.post(`/v1/invites/${inv.inviteId}/confirm`);
    if (c.status !== 200) throw new Error(`confirm answered ${c.status}`);
  }

  async sql<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
    return Array.from(await this.owner.unsafe(text, params as never[])) as unknown as T[];
  }

  /** Move a pending invite's expiry back (the audit-coverage trigger guards the table; switch it off for this one statement). */
  async expireInvite(inviteId: string): Promise<void> {
    await this.owner.begin(async (tx) => {
      await tx.unsafe(
        "alter table app.guardian_invite disable trigger guardian_invite_require_audit",
      );
      await tx.unsafe(
        "update app.guardian_invite set expires_at = now() - interval '1 day' where id = $1",
        [inviteId],
      );
      await tx.unsafe(
        "alter table app.guardian_invite enable trigger guardian_invite_require_audit",
      );
    });
  }

  async authUserExists(email: string): Promise<boolean> {
    const rows = await this.sql("select 1 from auth.users where lower(email) = lower($1)", [email]);
    return rows.length > 0;
  }

  async adultRowExists(email: string): Promise<boolean> {
    const rows = await this.sql(
      "select 1 from app.adult a join auth.users u on u.id = a.id where lower(u.email) = lower($1)",
      [email],
    );
    return rows.length > 0;
  }

  // ---------- 002: leagues, organizations, admins, MFA (the operator's side, done here) ----------

  /** `ops.create_league` as the owner: the operator CLI's command, without the CLI. */
  async createLeague(name: string): Promise<string> {
    const r = await this.sql<{ id: string }>("select ops.create_league($1) as id", [name]);
    return (r[0] as { id: string }).id;
  }

  async createOrg(leagueId: string | null, name: string): Promise<string> {
    const r = await this.sql<{ id: string }>("select ops.create_org($1::uuid, $2) as id", [
      leagueId,
      name,
    ]);
    return (r[0] as { id: string }).id;
  }

  /**
   * The operator's first-admin invite (`ops.create_admin_invite`; refused while the org has an admin).
   * Returns the link in the custom-scheme form the simulator opens (`sportsmgmt://a#t=<token>`, contracts/links.md).
   */
  async operatorInvite(
    orgId: string,
    name: string,
    email: string,
  ): Promise<{ inviteId: string; url: string; token: string }> {
    const token = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(token).digest("hex");
    const r = await this.sql<{ id: string }>(
      "select ops.create_admin_invite($1::uuid, $2, 'email', $3, decode($4, 'hex')) as id",
      [orgId, name, email, hash],
    );
    return { inviteId: (r[0] as { id: string }).id, url: `sportsmgmt://a#t=${token}`, token };
  }

  /**
   * 008b: the operator's league admin invite (`league:invite-admin`, i.e. `ops.create_league_admin_invite`; the role comes
   * from data, never named here). Returns the link in the custom-scheme form the simulator opens, as `operatorInvite` does.
   */
  async leagueAdminInvite(
    leagueId: string,
    name: string,
    email: string,
  ): Promise<{ inviteId: string; url: string; token: string }> {
    const token = randomBytes(32).toString("base64url");
    const hash = createHash("sha256").update(token).digest("hex");
    const r = await this.sql<{ id: string }>(
      "select ops.create_league_admin_invite($1::uuid, $2, 'email', $3, decode($4, 'hex')) as id",
      [leagueId, name, email, hash],
    );
    return { inviteId: (r[0] as { id: string }).id, url: `sportsmgmt://a#t=${token}`, token };
  }

  /** The active league memberships `adultId` holds in `leagueId` (008b: one per role). */
  async leagueMemberships(leagueId: string, adultId: string): Promise<number> {
    const r = await this.sql<{ n: string }>(
      "select count(*)::text as n from app.league_membership where league_id = $1 and adult_id = $2 and status = 'active'",
      [leagueId, adultId],
    );
    return Number((r[0] as { n: string }).n);
  }

  /** `sportsmgmt://a#t=<token>` (or the https form) to the raw token. */
  adminTokenOf(url: string): string {
    const m = /#t=([A-Za-z0-9_-]{43})$/.exec(url);
    if (!m) throw new Error("admin invite url has no token");
    return m[1] as string;
  }

  async acceptAdminInvite(p: Persona, token: string): Promise<string> {
    const r = await p.post<{ state: string }>("/v1/admin-invites/accept", { token });
    if (r.status !== 200) throw new Error(`admin accept answered ${r.status}`);
    return r.body.state;
  }

  /**
   * Set up a passkey for `p` through the API with a software authenticator (what the e2e phone does in its own
   * process), so `p` has a factor and a fresh check on its (upgraded) session.
   */
  async enrollPasskey(p: Persona, rpId: string): Promise<void> {
    const auth = createSoftAuthenticator({ rpId, origin: `https://${rpId}` });
    const e = await p.post<{
      factorId: string;
      challengeId: string;
      creationOptions: Parameters<SoftAuthenticator["create"]>[0];
    }>("/v1/mfa/enroll", { kind: "passkey" });
    if (e.status !== 200) throw new Error(`mfa enroll answered ${e.status}`);
    const credential = await auth.create(e.body.creationOptions);
    const v = await p.post<{ session: { accessToken: string } }>("/v1/mfa/verify", {
      factorId: e.body.factorId,
      challengeId: e.body.challengeId,
      passkey: { type: "create", credential },
    });
    if (v.status !== 200) throw new Error(`mfa verify (enrol) answered ${v.status}`);
    p.token = v.body.session.accessToken;
    p.authenticator = auth;
  }

  /** A new adult, made the first admin of `orgId` by the operator's invite, with a passkey and a fresh check. */
  async firstAdmin(
    orgId: string,
    email: string,
    name: { first: string; last: string },
    opts: { mfa?: boolean; rpId: string },
  ): Promise<Persona> {
    const p = await this.adult(email, name);
    const inv = await this.operatorInvite(orgId, `${name.first} ${name.last}`, email);
    const state = await this.acceptAdminInvite(p, inv.token);
    if (state !== "admin") throw new Error(`first-admin accept answered state ${state}`);
    if (opts.mfa !== false) await this.enrollPasskey(p, opts.rpId);
    return p;
  }

  /**
   * `invitee` becomes a co-admin of `orgId`: `by` (an MFA-checked admin) invites, `invitee` accepts, `by` confirms.
   * `invitee` has no factor afterwards (its phone sets one up).
   */
  async addCoAdmin(orgId: string, by: Persona, invitee: Persona): Promise<void> {
    const c = await by.post<{ invite: { inviteId: string }; inviteUrl: string }>(
      `/v1/admin/orgs/${orgId}/invites`,
      {
        inviteeName: `${invitee.firstName} ${invitee.lastName}`,
        contact: { kind: "email", value: invitee.email },
      },
    );
    if (c.status !== 201) throw new Error(`admin invite answered ${c.status}`);
    const state = await this.acceptAdminInvite(invitee, this.adminTokenOf(c.body.inviteUrl));
    if (state !== "awaiting_confirmation") throw new Error(`co-admin accept answered ${state}`);
    const k = await by.post(`/v1/admin/invites/${c.body.invite.inviteId}/confirm`);
    if (k.status !== 200) throw new Error(`admin confirm answered ${k.status}`);
  }

  async membershipId(orgId: string, p: Persona): Promise<string> {
    const r = await this.sql<{ id: string }>(
      "select id from app.membership where organization_id = $1 and adult_id = $2 and status = 'active'",
      [orgId, p.userId],
    );
    if (!r[0]) throw new Error("no active membership");
    return r[0].id;
  }

  async activeAdminCount(orgId: string): Promise<number> {
    const r = await this.sql<{ n: number }>(
      "select count(*)::int as n from app.membership where organization_id = $1 and status = 'active'",
      [orgId],
    );
    return (r[0] as { n: number }).n;
  }

  /** The adult's mfa_factor rows, oldest first. */
  async factorsOf(p: Persona) {
    return this.sql<{ kind: string; status: string; removed_reason: string | null }>(
      "select kind::text, status::text, removed_reason::text from app.mfa_factor where adult_id = $1 order by created_at",
      [p.userId],
    );
  }

  /** Move an open admin invite's expiry back (switch the table's user triggers off for this one statement). */
  async expireAdminInvite(inviteId: string): Promise<void> {
    await this.owner.begin(async (tx) => {
      await tx.unsafe("alter table app.admin_invite disable trigger user");
      await tx.unsafe(
        "update app.admin_invite set expires_at = now() - interval '1 day' where id = $1",
        [inviteId],
      );
      await tx.unsafe("alter table app.admin_invite enable trigger user");
    });
  }

  /**
   * Plants `adult` (an active coach of the org) as head of `teamId`, switching the table's user triggers off: the commands
   * never let a head be added while an invite holds the slot (006 §6.5), so FR-014's "head taken at confirm" only arises in a
   * race. pgTAP 069 plants it the same way (`tests.plant69`).
   */
  async plantHead(orgId: string, teamId: string, adult: Persona, actorId: string): Promise<void> {
    await this.owner.begin(async (tx) => {
      await tx.unsafe("set constraints all immediate");
      await tx.unsafe("alter table app.team_assignment disable trigger user");
      const r = await tx.unsafe(
        `insert into app.team_assignment (organization_id, team_id, membership_id, adult_id, role_key, position,
                                          created_by_adult_id, updated_by_adult_id)
           select m.organization_id, $2, m.id, m.adult_id, m.role, 'head', $4, $4
             from app.membership m
            where m.organization_id = $1 and m.adult_id = $3 and m.role = $5 and m.status = 'active'`,
        [orgId, teamId, adult.userId, actorId, COACH_ROLE],
      );
      await tx.unsafe("alter table app.team_assignment enable trigger user");
      if (r.count !== 1) throw new Error(`plantHead inserted ${r.count} rows`);
    });
  }

  async adultByEmail(email: string): Promise<string | undefined> {
    const r = await this.sql<{ id: string }>(
      "select a.id from app.adult a join auth.users u on u.id = a.id where lower(u.email) = lower($1)",
      [email],
    );
    return r[0]?.id;
  }

  // ---------- 004: seasons and divisions (through the admin API as an MFA-checked admin, as the app does) ----------

  /** The org's today (`seasons.today` of the org page: `app.org_today`, ADR 0013), as `YYYY-MM-DD`. `p` is an MFA-checked admin. */
  async orgToday(p: Persona, orgId: string): Promise<string> {
    const r = await p.get<{ seasons: { today: string } }>(`/v1/admin/orgs/${orgId}`);
    if (r.status !== 200) throw new Error(`org page answered ${r.status}`);
    return r.body.seasons.today;
  }

  /** A season made by `p` (`POST …/seasons` with a client id, optionally copying another season's divisions). */
  async createSeason(
    p: Persona,
    orgId: string,
    f: {
      name: string;
      sport?: "tackle_football" | "flag_football" | "cheer";
      startDate: string;
      endDate: string;
      ageAsOf?: string;
      copyFromSeasonId?: string;
    },
  ): Promise<{ id: string; version: number }> {
    const r = await p.post<{ id: string; version: number }>(`/v1/admin/orgs/${orgId}/seasons`, {
      id: randomUUID(),
      name: f.name,
      sport: f.sport ?? "tackle_football",
      startDate: f.startDate,
      endDate: f.endDate,
      ageAsOf: f.ageAsOf ?? f.startDate,
      copyFromSeasonId: f.copyFromSeasonId ?? null,
    });
    if (r.status !== 201) throw new Error(`create season answered ${r.status}`);
    return { id: r.body.id, version: r.body.version };
  }

  /** A division added by `p` (`POST …/divisions`). Grades are K = 0 … 12; ages 3 … 19. */
  async addDivision(
    p: Persona,
    orgId: string,
    seasonId: string,
    f: {
      name: string;
      basis?: "grade" | "age";
      rangeFrom: number;
      rangeTo: number;
      weightLimitLb?: number | null;
    },
  ): Promise<{ id: string }> {
    const id = randomUUID();
    const r = await p.post(`/v1/admin/orgs/${orgId}/seasons/${seasonId}/divisions`, {
      id,
      name: f.name,
      basis: f.basis ?? "grade",
      rangeFrom: f.rangeFrom,
      rangeTo: f.rangeTo,
      weightLimitLb: f.weightLimitLb ?? null,
    });
    if (r.status !== 201) throw new Error(`add division answered ${r.status}`);
    return { id };
  }

  private async seasonVersion(p: Persona, orgId: string, seasonId: string): Promise<number> {
    const r = await p.get<{ version: number }>(`/v1/admin/orgs/${orgId}/seasons/${seasonId}`);
    if (r.status !== 200) throw new Error(`season read answered ${r.status}`);
    return r.body.version;
  }

  /**
   * `p` (the co-admin) saves a change to the season at its current version: what makes the phone's open form stale
   * (FR-014). `fields` are the season's step-1 fields (`name`, `endDate`, ...).
   */
  async updateSeasonAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    fields: Record<string, string>,
  ): Promise<void> {
    const expectedVersion = await this.seasonVersion(p, orgId, seasonId);
    const r = await p.call("PATCH", `/v1/admin/orgs/${orgId}/seasons/${seasonId}`, {
      ...fields,
      expectedVersion,
    });
    if (r.status !== 200) throw new Error(`season update answered ${r.status}`);
  }

  /** `p` saves a change to one division (`PATCH …/divisions/{id}`) at its current version (a division conflict). */
  async updateDivisionAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    divisionId: string,
    fields: Record<string, unknown>,
  ): Promise<void> {
    const r = await p.get<{ divisions: { id: string; version: number }[] }>(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}`,
    );
    const d = r.body.divisions?.find((x) => x.id === divisionId);
    if (r.status !== 200 || !d) throw new Error(`division read answered ${r.status}`);
    const u = await p.call(
      "PATCH",
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/divisions/${divisionId}`,
      { ...fields, expectedVersion: d.version },
    );
    if (u.status !== 200) throw new Error(`division update answered ${u.status}`);
  }

  /** `p` archives (`archive`) or deletes (`delete`, an empty season only) the season at its current version. */
  async seasonCommandAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    command: "archive" | "delete",
  ): Promise<void> {
    const expectedVersion = await this.seasonVersion(p, orgId, seasonId);
    const r = await p.post(`/v1/admin/orgs/${orgId}/seasons/${seasonId}/${command}`, {
      expectedVersion,
    });
    if (r.status !== 200 && r.status !== 204)
      throw new Error(`season ${command} answered ${r.status}`);
  }

  // ---------- 012 team chat (public API only; contracts/api.md "Room and posts", "Reports") ----------

  /** `p` posts in a team's room (`POST /v1/chat/rooms/{teamId}/posts`, 201). `mentionAdultIds` must appear as "@Name" in `text`. */
  async chatPost(
    p: Persona,
    teamId: string,
    text: string,
    f: { quotePostId?: string | null; mentionAdultIds?: string[] } = {},
  ): Promise<{ id: string; cursor: string; version: number }> {
    const r = await p.post<{ post: { id: string; cursor: string; version: number } }>(
      `/v1/chat/rooms/${teamId}/posts`,
      {
        postId: randomUUID(),
        text,
        quotePostId: f.quotePostId ?? null,
        mentionAdultIds: f.mentionAdultIds ?? [],
      },
    );
    if (r.status !== 201) throw new Error(`chat post answered ${r.status}`);
    return r.body.post;
  }

  /** `p` edits their own post (`PATCH /v1/chat/posts/{id}`); returns the new version. */
  async chatEdit(
    p: Persona,
    postId: string,
    text: string,
    expectedVersion = 1,
    mentionAdultIds: string[] = [],
  ): Promise<number> {
    const r = await p.call<{ post: { version: number } }>("PATCH", `/v1/chat/posts/${postId}`, {
      expectedVersion,
      text,
      mentionAdultIds,
    });
    if (r.status !== 200) throw new Error(`chat edit answered ${r.status}`);
    return r.body.post.version;
  }

  /** `p` mutes or unmutes a room (`PUT /v1/chat/rooms/{teamId}/mute`, 204). */
  async chatMute(p: Persona, teamId: string, muted: boolean): Promise<void> {
    const r = await p.call("PUT", `/v1/chat/rooms/${teamId}/mute`, { muted });
    if (r.status !== 204) throw new Error(`chat mute answered ${r.status}`);
  }

  /** `p` reports a post (`POST /v1/chat/posts/{id}/report`, 201); returns the report id. */
  async chatReport(p: Persona, postId: string, note: string | null): Promise<string> {
    const reportId = randomUUID();
    const r = await p.post(`/v1/chat/posts/${postId}/report`, { reportId, note });
    if (r.status !== 201) throw new Error(`chat report answered ${r.status}`);
    return reportId;
  }

  /** `p` removes a post (`POST /v1/chat/posts/{id}/remove`, 200). */
  async chatRemove(p: Persona, postId: string, reportId?: string): Promise<void> {
    const r = await p.post(`/v1/chat/posts/${postId}/remove`, reportId ? { reportId } : {});
    if (r.status !== 200) throw new Error(`chat remove answered ${r.status}`);
  }

  /**
   * Registers a phone for `p` (a harness-side installation, never the simulator's) and records the "yes" a chat push needs:
   * the purpose and wording of the recipient's place (contracts "Wording": guardian v2, staff v3, admin v2).
   */
  async registerChatPush(
    p: Persona,
    purpose: "guardian_notices" | "staff_notices" | "admin_notices",
  ): Promise<void> {
    const installationId = randomUUID();
    const wording = {
      guardian_notices: "push.guardian_notices.v2",
      staff_notices: "push.staff_notices.v3",
      admin_notices: "push.admin_notices.v2",
    }[purpose];
    // A guardian's "yes" rides on the registration (`/v1/consent` takes only a guardian's "no"); staff and admins answer through `/v1/consent`.
    const put = await p.call("PUT", `/v1/push-registrations/${installationId}`, {
      expoPushToken: `ExponentPushToken[${rand(10)}]`,
      platform: "ios",
      ...(purpose === "guardian_notices" ? { consentWordingVersion: wording } : {}),
    });
    if (put.status !== 204) throw new Error(`push registration answered ${put.status}`);
    if (purpose === "guardian_notices") return;
    const consent = await p.post("/v1/consent", {
      installationId,
      channel: "push",
      purpose,
      granted: true,
      consentWordingVersion: wording,
    });
    if (consent.status !== 204) throw new Error(`consent answered ${consent.status}`);
  }

  /** The push rows a chat post queued, by recipient adult (`app.push_outbox`: the e2e API runs the fake sender, which keeps no log a runner can read). */
  async chatOutbox(postId: string): Promise<{ adult_id: string; status: string }[]> {
    return this.sql<{ adult_id: string; status: string }>(
      `select r.adult_id, o.status::text as status
         from app.push_outbox o join app.push_registration r on r.id = o.push_registration_id
        where o.chat_post_id = $1::uuid order by o.id`,
      [postId],
    );
  }

  /** A team added by `p` (`POST …/divisions/{id}/teams` with a client id, 201; a replay answers 200). */
  async addTeam(
    p: Persona,
    orgId: string,
    seasonId: string,
    divisionId: string,
    name: string,
  ): Promise<{ id: string }> {
    const id = randomUUID();
    const r = await p.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/divisions/${divisionId}/teams`,
      { id, name },
    );
    if (r.status !== 201) throw new Error(`add team answered ${r.status}`);
    return { id };
  }

  // ---------- 011: schedules (through the public admin API, as the phone does) ----------

  /** `p` adds games or practices to the team (`POST …/teams/{id}/events`, 201). `req` is `AddEventsRequest` without `addId`. Returns the new events' ids. */
  async addEventsAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    req: Record<string, unknown>,
  ): Promise<string[]> {
    const r = await p.post<{ eventIds: string[] }>(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/events`,
      { addId: randomUUID(), ...req },
    );
    if (r.status !== 201) throw new Error(`add events answered ${r.status}`);
    return r.body.eventIds;
  }

  /** The event's current version (`GET …/events/{id}`, `EventDetail.event.version`). */
  async eventVersion(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    eventId: string,
  ): Promise<number> {
    const r = await p.get<{ event: { version: number } }>(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/events/${eventId}`,
    );
    if (r.status !== 200) throw new Error(`event read answered ${r.status}`);
    return r.body.event.version;
  }

  /** `p` changes the event at its current version (`PATCH …/events/{id}`; `patch` is `EventPatch`, e.g. `{ startTime: "09:00" }`). */
  async changeEventAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    eventId: string,
    patch: Record<string, unknown>,
  ): Promise<void> {
    const expectedVersion = await this.eventVersion(p, orgId, seasonId, teamId, eventId);
    const r = await p.call(
      "PATCH",
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/events/${eventId}`,
      { expectedVersion, patch },
    );
    if (r.status !== 200) throw new Error(`change event answered ${r.status}`);
  }

  /** `p` cancels the event at its current version (`POST …/events/{id}/cancel`); `reasonText` only with reason `other`. */
  async cancelEventAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    eventId: string,
    reason: "weather" | "lightning" | "heat" | "field_closed" | "other",
    reasonText: string | null = null,
  ): Promise<void> {
    const expectedVersion = await this.eventVersion(p, orgId, seasonId, teamId, eventId);
    const r = await p.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/events/${eventId}/cancel`,
      { expectedVersion, reason, reasonText },
    );
    if (r.status !== 200) throw new Error(`cancel event answered ${r.status}`);
  }

  /** `p` deletes the event at its current version (`POST …/events/{id}/delete`, 204). */
  async deleteEventAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    eventId: string,
  ): Promise<void> {
    const expectedVersion = await this.eventVersion(p, orgId, seasonId, teamId, eventId);
    const r = await p.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/events/${eventId}/delete`,
      { expectedVersion },
    );
    if (r.status !== 204) throw new Error(`delete event answered ${r.status}`);
  }

  /** The team's current version, read from the season (teams ride inside `SeasonDetail`). */
  private async teamVersion(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
  ): Promise<number> {
    const r = await p.get<{ divisions: { teams: { id: string; version: number }[] }[] }>(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}`,
    );
    const t = r.body.divisions?.flatMap((d) => d.teams).find((x) => x.id === teamId);
    if (r.status !== 200 || !t) throw new Error(`team read answered ${r.status}`);
    return t.version;
  }

  /**
   * `p` saves a change to one team (`PATCH …/teams/{id}`: `name` and/or `divisionId`) at its current version, so
   * a form open on the phone is stale afterwards (a team conflict).
   */
  async updateTeamAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    fields: { name?: string; divisionId?: string },
  ): Promise<void> {
    const expectedVersion = await this.teamVersion(p, orgId, seasonId, teamId);
    const r = await p.call("PATCH", `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}`, {
      ...fields,
      expectedVersion,
    });
    if (r.status !== 200) throw new Error(`team update answered ${r.status}`);
  }

  /** `p` archives, restores or deletes the team at its current version. */
  async teamCommandAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    command: "archive" | "restore" | "delete",
  ): Promise<void> {
    const expectedVersion = await this.teamVersion(p, orgId, seasonId, teamId);
    const r = await p.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/${command}`,
      { expectedVersion },
    );
    if (r.status !== 200) throw new Error(`team ${command} answered ${r.status}`);
  }

  /** `p` removes a division (`POST …/divisions/{id}/remove`) at its current version; it must hold no team. */
  async removeDivisionAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    divisionId: string,
  ): Promise<void> {
    const r = await p.get<{ divisions: { id: string; version: number }[] }>(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}`,
    );
    const d = r.body.divisions?.find((x) => x.id === divisionId);
    if (r.status !== 200 || !d) throw new Error(`division read answered ${r.status}`);
    const u = await p.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/divisions/${divisionId}/remove`,
      { expectedVersion: d.version },
    );
    if (u.status !== 200 && u.status !== 204)
      throw new Error(`division remove answered ${u.status}`);
  }

  // ---------- 006: staff and coaches (through the admin API as an MFA-checked admin, as the app does) ----------

  /** A staff invite made by `p` (`POST …/invites` with a role, and for a team role the team and position). */
  async inviteStaff(
    p: Persona,
    orgId: string,
    f: { name: string; email: string; roleKey?: string; teamId?: string; position?: StaffPosition },
  ): Promise<{ inviteId: string; token: string; url: string }> {
    const r = await p.post<{ invite: { inviteId: string }; inviteUrl: string }>(
      `/v1/admin/orgs/${orgId}/invites`,
      {
        id: randomUUID(),
        inviteeName: f.name,
        contact: { kind: "email", value: f.email },
        roleKey: f.roleKey ?? COACH_ROLE,
        ...(f.teamId ? { teamId: f.teamId } : {}),
        ...(f.position ? { position: f.position } : {}),
      },
    );
    if (r.status !== 201) throw new Error(`staff invite answered ${r.status}`);
    return {
      inviteId: r.body.invite.inviteId,
      token: this.adminTokenOf(r.body.inviteUrl),
      url: r.body.inviteUrl,
    };
  }

  /** The invitee accepts a staff invite (by its link) and `by` confirms it (`position` "assistant" is FR-014's override). */
  async confirmStaffInvite(
    by: Persona,
    invite: { inviteId: string },
    position?: "assistant",
  ): Promise<void> {
    const k = await by.post(
      `/v1/admin/invites/${invite.inviteId}/confirm`,
      position ? { position } : undefined,
    );
    if (k.status !== 200) throw new Error(`staff confirm answered ${k.status}`);
  }

  /** `invitee` becomes a coach: `by` invites (to `teamId` in `position`, when given), `invitee` accepts, `by` confirms. */
  async addCoach(
    orgId: string,
    by: Persona,
    invitee: Persona,
    f: { teamId?: string; position?: StaffPosition } = {},
  ): Promise<void> {
    const inv = await this.inviteStaff(by, orgId, {
      name: `${invitee.firstName} ${invitee.lastName}`,
      email: invitee.email,
      ...f,
    });
    const state = await this.acceptAdminInvite(invitee, inv.token);
    if (state !== "awaiting_confirmation") throw new Error(`coach accept answered ${state}`);
    await this.confirmStaffInvite(by, inv);
  }

  /** The season as the admin API shows it, with each team's staff (null without `staff.read`). */
  async seasonStaff(p: Persona, orgId: string, seasonId: string): Promise<SeasonStaffView> {
    const r = await p.get<SeasonStaffView>(`/v1/admin/orgs/${orgId}/seasons/${seasonId}`);
    if (r.status !== 200) throw new Error(`season read answered ${r.status}`);
    return r.body;
  }

  /** One team's staff entries (members and invites) from the season. */
  async teamStaff(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
  ): Promise<StaffEntryView[]> {
    const s = await this.seasonStaff(p, orgId, seasonId);
    const t = s.divisions.flatMap((d) => d.teams).find((x) => x.id === teamId);
    if (!t) throw new Error("team not found in the season");
    return t.staff ?? [];
  }

  /** `p` puts an existing staff member on a team (`POST …/teams/{id}/staff`, no invite: FR-008). */
  async assignStaffAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    adult: Persona,
    position: StaffPosition | null,
    roleKey = COACH_ROLE,
  ): Promise<void> {
    const r = await p.post(`/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/staff`, {
      id: randomUUID(),
      adultId: adult.userId,
      roleKey,
      position,
    });
    if (r.status !== 201 && r.status !== 200) throw new Error(`assign staff answered ${r.status}`);
  }

  private async memberEntry(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    adult: Persona,
  ) {
    const entries = await this.teamStaff(p, orgId, seasonId, teamId);
    const e = entries.find((x) => x.kind === "member" && x.adultId === adult.userId);
    if (e?.kind !== "member") throw new Error("the person is not on the team");
    return { e, head: entries.find((x) => x.kind === "member" && x.position === "head") };
  }

  /**
   * `p` sets the person's position on a team at its current version (a swap when someone else is head), so a sheet open
   * on the phone is stale afterwards.
   */
  async setPositionAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    adult: Persona,
    position: StaffPosition,
  ): Promise<void> {
    const { e, head } = await this.memberEntry(p, orgId, seasonId, teamId, adult);
    const headId = head && head.kind === "member" ? head.assignmentId : null;
    const r = await p.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/staff/${e.assignmentId}/position`,
      { expectedVersion: e.version, position, expectedHeadAssignmentId: headId },
    );
    if (r.status !== 200) throw new Error(`set position answered ${r.status}`);
  }

  /** `p` takes the person off one team (`…/staff/{assignmentId}/remove`); they stay on staff. */
  async unassignAs(
    p: Persona,
    orgId: string,
    seasonId: string,
    teamId: string,
    adult: Persona,
  ): Promise<void> {
    const { e } = await this.memberEntry(p, orgId, seasonId, teamId, adult);
    const r = await p.post(
      `/v1/admin/orgs/${orgId}/seasons/${seasonId}/teams/${teamId}/staff/${e.assignmentId}/remove`,
      { expectedVersion: e.version },
    );
    if (r.status !== 200) throw new Error(`unassign answered ${r.status}`);
  }

  /** The Staff page (`GET …/staff`), as `p` sees it. */
  async staffPage(p: Persona, orgId: string, seasonId?: string): Promise<StaffPageView> {
    const q = seasonId ? `?seasonId=${seasonId}` : "";
    const r = await p.get<StaffPageView>(`/v1/admin/orgs/${orgId}/staff${q}`);
    if (r.status !== 200) throw new Error(`staff page answered ${r.status}`);
    return r.body;
  }

  /** `p` removes the adult's coach membership and all their assignments (`…/remove-from-staff`, SI-13's ids). */
  async removeFromStaffAs(
    p: Persona,
    orgId: string,
    adult: Persona,
    roleKey = COACH_ROLE,
  ): Promise<void> {
    const r = await p.get<{
      memberships: { membershipId: string; roleKey: string }[];
      seasons: { assignments: { assignmentId: string }[] }[];
    }>(`/v1/admin/orgs/${orgId}/people/${adult.userId}`);
    if (r.status !== 200) throw new Error(`person page answered ${r.status}`);
    const m = r.body.memberships.find((x) => x.roleKey === roleKey);
    if (!m) throw new Error("the person holds no such membership");
    const u = await p.post(
      `/v1/admin/orgs/${orgId}/memberships/${m.membershipId}/remove-from-staff`,
      {
        expectedAssignmentIds: r.body.seasons.flatMap((s) =>
          s.assignments.map((a) => a.assignmentId),
        ),
      },
    );
    if (u.status !== 204 && u.status !== 200)
      throw new Error(`remove from staff answered ${u.status}`);
  }
}

/** The one team-scoped role 006 ships (data-model §3: `ops.define_role('coach', …)`); the app never names it, the harness does. */
export const COACH_ROLE = "coach";
export type StaffPosition = "head" | "assistant";
export type StaffEntryView =
  | {
      kind: "member";
      assignmentId: string;
      adultId: string;
      firstName: string;
      lastName: string;
      position: StaffPosition | null;
      version: number;
    }
  | { kind: "invite"; inviteId: string; inviteeName: string; position: StaffPosition | null };
export interface SeasonStaffView {
  divisions: {
    name: string;
    teams: { id: string; name: string; staff: StaffEntryView[] | null }[];
  }[];
}
export interface StaffPageView {
  seasonId: string | null;
  people: {
    adultId: string;
    firstName: string;
    lastName: string;
    memberships: { roleKey: string }[];
    assignments: { teamName: string; position: StaffPosition | null }[];
  }[];
  invites: { inviteeName: string; team: { name: string } | null; position: StaffPosition | null }[];
}

/**
 * The TOTP helper the flows call (research R10): `GET /totp/<udid>` answers `{"code":"123456"}` for the setup key the
 * phone copied ("Copy setup key" -> the simulator's pasteboard), remembered per simulator after the first read so the
 * later check works after the pasteboard holds something else. A code is never handed out in the last 4 s of its 30 s
 * step (the answer waits for the next step). `GET /totp/<udid>/forget` clears the remembered key. Nothing is logged.
 */
export function startTotpHelper(
  port: number,
  pasteboard: (udid: string) => string,
): {
  server: Server;
  secretFor: (udid: string) => string | undefined;
  forget: (udid: string) => void;
} {
  const secrets = new Map<string, string>();
  const BASE32 = /^[A-Z2-7]{16,64}$/;
  const server = createServer((req, res) => {
    const m = /^\/totp\/([0-9A-Fa-f-]{36})(\/forget)?$/.exec(req.url ?? "");
    if (!m) {
      res.writeHead(404).end();
      return;
    }
    const udid = m[1] as string;
    if (m[2]) {
      secrets.delete(udid);
      res.writeHead(204).end();
      return;
    }
    const seen = pasteboard(udid)
      .replace(/[\s-]+/g, "")
      .toUpperCase();
    if (BASE32.test(seen)) secrets.set(udid, seen);
    const secret = secrets.get(udid);
    if (!secret) {
      res.writeHead(404, { "content-type": "application/json" }).end('{"error":"no setup key"}');
      return;
    }
    const toNext = 30000 - (Date.now() % 30000);
    const wait = toNext < 4000 ? toNext + 100 : 0;
    setTimeout(() => {
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(JSON.stringify({ code: totpCode(secret) }));
    }, wait);
  });
  server.listen(port, "127.0.0.1");
  return { server, secretFor: (u) => secrets.get(u), forget: (u) => void secrets.delete(u) };
}
