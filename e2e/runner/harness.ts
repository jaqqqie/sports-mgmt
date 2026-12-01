/**
 * Other actors for the e2e runner (T035). Personas get real sessions through the Auth admin
 * `generateLink({type:'magiclink'})` and `verifyOtp({token_hash})` (research S1: no email, no `max_frequency`),
 * then call the API over HTTP like the phone does. Nothing here prints a key, a token or an address.
 */
import { randomBytes } from "node:crypto";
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
    readonly token: string,
    private readonly apiBase: string,
  ) {}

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

  /** A unique `@example.test` address: the 60 s resend limit is per address (research S1). */
  email(label: string): string {
    return `${label.toLowerCase().replace(/[^a-z0-9-]/g, "-")}-${rand(3)}@example.test`;
  }

  /**
   * A new auth.sessions row for `email` (creates the user if missing). Returns the access token.
   * Auth refuses a second link for the same user within 60 s ("you can only request this after N seconds", 429):
   * wait that long and try again.
   */
  async newSession(email: string): Promise<{ userId: string; accessToken: string }> {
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
      if (v.error || !v.data.session) throw new Error("verifyOtp failed");
      return { userId: v.data.session.user.id, accessToken: v.data.session.access_token };
    }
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
}
