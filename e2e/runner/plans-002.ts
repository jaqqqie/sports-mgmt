/** Runner plans for the 002 flows (org admin with MFA). Shared helpers: plans.ts. */
import type { Persona } from "./harness.ts";
import { assert, biometric, CARLA, type Ctx, fresh, noticeKinds, type Plan } from "./plans.ts";

// The 002 plans keep the phone's persona in `c.s` so the runner's session-link marker finds it (State is in plans.ts).
// ---------- 002: org admin with MFA ----------

const HAL = { first: "Hal", last: "Admin" };
const IDA = { first: "Ida", last: "Admin" };
const OLGA = { first: "Olga", last: "Plain" };
const adminLink = (token: string) => `sportsmgmt://a#t=${token}`;

/** League HCYFL and org Chargers (the operator's `league:create` and `org:create`). */
async function org(c: Ctx): Promise<void> {
  const league = await c.h.createLeague("HCYFL");
  c.s.orgId = await c.h.createOrg(league, "Chargers");
}
/** Hal (EMAIL) is the org's only admin, by the operator's first-admin invite, with no second step yet. */
async function halSolo(c: Ctx): Promise<Persona> {
  await org(c);
  const hal = await c.h.firstAdmin(c.s.orgId, c.h.email("hal"), HAL, {
    mfa: false,
    rpId: c.linksHost,
  });
  c.env.EMAIL = hal.email;
  c.s.hal = hal;
  return hal;
}
/** Ida (EMAIL2, second step set up) is the first admin; Hal (EMAIL) joined as co-admin and has no second step yet. */
async function duo(c: Ctx): Promise<void> {
  await org(c);
  const ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA, { rpId: c.linksHost });
  const hal = await c.h.adult(c.h.email("hal"), HAL);
  await c.h.addCoAdmin(c.s.orgId, ida, hal);
  c.env.EMAIL = hal.email;
  c.env.EMAIL2 = ida.email;
  c.s.hal = hal;
  c.s.ida = ida;
}
/** Hal solo plus Ida (EMAIL2) as an adult with a profile and no role: the invitee the harness accepts for. */
async function halSoloAndPlainIda(c: Ctx): Promise<void> {
  await halSolo(c);
  const ida = await c.h.adult(c.h.email("ida"), IDA);
  c.env.EMAIL2 = ida.email;
  c.s.ida = ida;
}
const halId = (c: Ctx) => c.h.adultByEmail(c.env.EMAIL as string);
const adminToken = (c: Ctx) => c.h.adminTokenOf(c.copied.ADMIN_INVITE_URL as string);
async function status(p: Persona, path: string): Promise<number> {
  return (await p.get(path)).status;
}

const membershipStatuses = async (c: Ctx, p: Persona) =>
  (
    await c.h.sql<{ status: string; ended_by_kind: string | null }>(
      "select status::text, ended_by_kind::text from app.membership where organization_id = $1 and adult_id = $2 order by started_at",
      [c.s.orgId, p.userId],
    )
  ).map((r) => r.status);
const lookupState = async (p: Persona, token: string) =>
  (await p.post<{ state: string }>("/v1/admin-invites/lookup", { token })).body.state;
async function inviteByIda(c: Ctx, name: string, email: string) {
  const r = await c.s.ida.post<{ invite: { inviteId: string }; inviteUrl: string }>(
    `/v1/admin/orgs/${c.s.orgId}/invites`,
    { inviteeName: name, contact: { kind: "email", value: email } },
  );
  assert(r.status === 201, `Ida invites ${name} (answered ${r.status})`);
  return { inviteId: r.body.invite.inviteId, token: c.h.adminTokenOf(r.body.inviteUrl) };
}

export const PLANS_002: Record<string, Plan> = {
  "admin-us1-01-first-admin-passkey": {
    seed: async (c) => {
      await org(c);
      c.env.EMAIL = c.h.email("hal");
      const inv = await c.h.operatorInvite(c.s.orgId, "Hal Admin", c.env.EMAIL);
      c.env.INVITE_URL = inv.url;
    },
    checks: [
      async (c) => {
        const id = await halId(c);
        assert(id, "Hal has an adult row");
        const m = await c.h.sql(
          "select 1 from app.membership where organization_id = $1 and adult_id = $2 and status = 'active'",
          [c.s.orgId, id],
        );
        assert(m.length === 1, "Hal is an active admin as soon as he accepts (US1-2)");
        const f = await c.h.sql("select 1 from app.mfa_factor where adult_id = $1", [id]);
        assert(f.length === 0, "no second step yet");
      },
      async (c) => {
        const id = (await halId(c)) as string;
        const f = await c.h.sql<{ kind: string; status: string }>(
          "select kind::text, status::text from app.mfa_factor where adult_id = $1",
          [id],
        );
        assert(
          f.length === 1 && f[0]?.kind === "passkey" && f[0].status === "active",
          "one active passkey",
        );
      },
    ],
  },
  "admin-us1-02-totp-fallback": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        const f = await c.h.factorsOf(c.s.hal);
        assert(
          f.length === 1 && f[0]?.kind === "totp" && f[0].status === "active",
          "one active totp factor",
        );
      },
    ],
  },
  "admin-us1-03-mfa-check": { seed: async (c) => void (await halSolo(c)) },
  "admin-us1-04-guardian-unaffected": {
    seed: async (c) => {
      await halSolo(c);
      await c.h.createChild(c.s.hal);
      const olga = await c.h.adult(c.h.email("olga"), OLGA);
      c.env.EMAIL2 = olga.email;
      c.s.olga = olga;
    },
  },
  "admin-us1-05-gate-before-admin": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        const o = c.s.orgId;
        const hal = c.s.hal;
        const listStatus = await status(hal, "/v1/admin/orgs");
        assert(listStatus === 403, `org list refused without a check (answered ${listStatus})`);
        assert((await status(hal, `/v1/admin/orgs/${o}`)) === 403, "org page refused");
        const inv = await hal.post(`/v1/admin/orgs/${o}/invites`, {
          inviteeName: "Nobody",
          contact: { kind: "email", value: "nobody@example.test" },
        });
        assert(inv.status === 403, "invite refused");
        assert((await c.h.factorsOf(c.s.hal)).length === 0, "no factor row");
      },
      async (c) => {
        assert((await c.h.factorsOf(c.s.hal)).length === 0, "nothing was saved");
      },
    ],
  },

  "admin-us2-01-invite-coadmin": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        const r = await c.h.sql<{
          status: string;
          inviter_kind: string;
          invited_by_adult_id: string;
        }>(
          "select status::text, inviter_kind::text, invited_by_adult_id from app.admin_invite where organization_id = $1 and invitee_name = 'Ida Admin'",
          [c.s.orgId],
        );
        assert(r.length === 1 && r[0]?.status === "pending", "one pending invite for Ida Admin");
        assert(
          r[0]?.inviter_kind === "adult" && r[0].invited_by_adult_id === c.s.hal.userId,
          "created by Hal",
        );
      },
    ],
  },
  "admin-us2-02-accept-confirm": {
    seed: async (c) => void (await halSoloAndPlainIda(c)),
    checks: [
      async (c) => {
        const accepted = await c.h.acceptAdminInvite(c.s.ida, adminToken(c));
        assert(
          accepted.state === "admin",
          `Ida is an admin as soon as she accepts (${accepted.state})`,
        );
        assert(
          (await membershipStatuses(c, c.s.ida)).join() === "active",
          "Ida is an active admin right after accepting (025)",
        );
      },
      async (c) => {
        assert((await membershipStatuses(c, c.s.ida)).join() === "active", "Ida stays an admin");
        assert((await c.h.factorsOf(c.s.ida)).length === 0, "Ida has no second step yet");
      },
    ],
  },
  "admin-us2-03-revoke-reshare": {
    seed: async (c) => void (await halSoloAndPlainIda(c)),
    checks: [
      async (c) => {
        assert(
          (await lookupState(c.s.ida, adminToken(c))) === "invalid",
          "the first link is invalid after Share again",
        );
      },
      async (c) => {
        const r = await c.h.sql<{ status: string }>(
          // Hal's own first-admin invite is confirmed; Ida's co-admin invite is the other row.
          "select status::text from app.admin_invite where organization_id = $1 and status <> 'confirmed'",
          [c.s.orgId],
        );
        assert(r.length === 1 && r[0]?.status === "revoked", "the invite is revoked");
        assert(
          (await lookupState(c.s.ida, adminToken(c))) === "invalid",
          "the first link stays invalid",
        );
      },
    ],
  },
  "admin-us2-04-invalid-link": {
    variants: ["revoked", "declined", "accepted", "expired"],
    seed: async (c) => {
      await org(c);
      c.s.ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA, { rpId: c.linksHost });
      fresh(c);
      c.s.carla = await c.h.adult(c.env.EMAIL as string, CARLA);
      // 025: only the invited address can close the invite, so the "someone else" variants invite Dan, not Carla
      const dan = c.h.email("dan");
      const byDan = c.variant === "declined" || c.variant === "accepted";
      const inv = await inviteByIda(
        c,
        byDan ? "Dan Ortiz" : "Carla Mendes",
        byDan ? dan : (c.env.EMAIL as string),
      );
      c.s.adminInvite = inv;
      c.env.INVITE_URL = adminLink(inv.token);
      switch (c.variant) {
        case "revoked":
          assert(
            (await c.s.ida.post(`/v1/admin/invites/${inv.inviteId}/revoke`)).status === 204,
            "revoke",
          );
          break;
        case "declined": {
          const d = await c.h.adult(dan, { first: "Dan", last: "Ortiz" });
          assert(
            (await d.post("/v1/admin-invites/decline", { token: inv.token })).status === 204,
            "decline",
          );
          break;
        }
        case "accepted": {
          const d = await c.h.adult(dan, { first: "Dan", last: "Ortiz" });
          assert(
            (await c.h.acceptAdminInvite(d, inv.token)).state === "admin",
            "accepted by the invitee",
          );
          break;
        }
        case "expired":
          await c.h.expireAdminInvite(inv.inviteId);
          break;
      }
    },
    checks: [
      async (c) => {
        const id = await halId(c);
        assert(id, "Carla has an adult row");
        const m = await c.h.sql("select 1 from app.membership where adult_id = $1", [id]);
        assert(m.length === 0, "Carla holds no membership");
        const carla = c.s.carla;
        const me = await carla.get<{ admin: { orgCount: number } }>("/v1/me");
        assert(me.body.admin.orgCount === 0, "Carla has no Admin tab");
      },
    ],
  },
  "admin-us2-05-remove": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        assert((await membershipStatuses(c, c.s.ida)).join() === "removed", "Ida is removed");
        assert((await membershipStatuses(c, c.s.hal)).join() === "active", "Hal is still an admin");
        // No longer an active admin of the org: its page is 404 and her org list is empty (api.md: 404 before 403).
        assert(
          (await status(c.s.ida, `/v1/admin/orgs/${c.s.orgId}`)) === 404,
          "Ida is refused at once",
        );
        const orgs = await c.s.ida.get<{ orgs: unknown[] }>("/v1/admin/orgs");
        assert(orgs.status === 200 && orgs.body.orgs.length === 0, "Ida has no orgs");
        assert(
          (await noticeKinds(c.s.ida)).includes("admin_removed"),
          "Ida has an admin_removed notice",
        );
      },
    ],
  },
  "admin-us2-06-leave": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        assert((await membershipStatuses(c, c.s.hal)).join() === "left", "Hal has left");
        assert((await membershipStatuses(c, c.s.ida)).join() === "active", "Ida is still an admin");
        assert((await noticeKinds(c.s.ida)).includes("admin_left"), "Ida has an admin_left notice");
      },
    ],
  },
  "admin-us2-07-last-admin": {
    seed: async (c) => void (await halSolo(c)),
    checks: [
      async (c) => {
        assert(
          (await membershipStatuses(c, c.s.hal)).join() === "active",
          "Hal is still the admin",
        );
        assert((await c.h.activeAdminCount(c.s.orgId)) === 1, "the org still has its one admin");
      },
    ],
  },

  "admin-us3-02-coadmin-reset": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        const f = await c.h.factorsOf(c.s.ida);
        assert(
          f[0]?.status === "removed" && f[0].removed_reason === "co_admin_reset",
          "Ida's factor is removed by a co-admin reset",
        );
        // A reset ends every session Ida had (security review F1): her old one is refused outright.
        assert((await status(c.s.ida, "/v1/mfa")) === 401, "Ida's old session has ended");
        const ida = await c.h.existing(c.s.ida.email, IDA);
        const m = await ida.get<{ factor: unknown }>("/v1/mfa");
        assert(m.status === 200 && m.body.factor === null, "Ida has no factor");
        assert((await status(ida, "/v1/admin/orgs")) === 403, "Ida's admin reads are refused");
        assert((await membershipStatuses(c, c.s.ida)).join() === "active", "Ida is still an admin");
      },
    ],
  },
  "admin-us3-03-lockout": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        assert(
          (await noticeKinds(c.s.ida)).includes("admin_mfa_locked_out"),
          "Ida has an admin_mfa_locked_out notice",
        );
      },
    ],
  },

  "admin-nav-01-notice-to-confirm": {
    enroll: true,
    biometric,
    seed: async (c) => void (await halSoloAndPlainIda(c)),
    checks: [
      async (c) => {
        const accepted = await c.h.acceptAdminInvite(c.s.ida, adminToken(c));
        assert(
          accepted.state === "admin",
          `Ida is an admin as soon as she accepts (${accepted.state})`,
        );
      },
    ],
  },
  "admin-nav-02-removed-while-open": {
    seed: async (c) => void (await duo(c)),
    checks: [
      async (c) => {
        const m = await c.h.membershipId(c.s.orgId, c.s.hal);
        const r = await c.s.ida.post(`/v1/admin/orgs/${c.s.orgId}/admins/${m}/remove`);
        assert(r.status === 204, `Ida removes Hal (answered ${r.status})`);
      },
    ],
  },

  "admin-edge-limit": {
    seed: async (c) => {
      await duo(c);
      for (let i = 0; i < 8; i++)
        await inviteByIda(c, `Invitee ${i}`, `limit${i}.invited@example.test`);
      const d = await c.s.ida.get<{ limits: { used: number } }>(`/v1/admin/orgs/${c.s.orgId}`);
      assert(d.body.limits.used === 10, "10 admins and invites in use");
    },
  },
  "admin-edge-already-admin": {
    seed: async (c) => {
      await duo(c);
      const inv = await inviteByIda(c, "Hal Admin", c.env.EMAIL as string);
      c.env.INVITE_URL = adminLink(inv.token);
    },
    checks: [
      async (c) => {
        assert(
          (await membershipStatuses(c, c.s.hal)).join() === "active",
          "Hal has one active membership",
        );
        assert((await membershipStatuses(c, c.s.ida)).join() === "active", "Ida is still an admin");
      },
    ],
  },
  "a11y-02-admin-tour": { seed: async (c) => void (await duo(c)) },
};
