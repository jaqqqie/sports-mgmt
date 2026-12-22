/** Runner plans for the 002 flows (org admin). Shared helpers: plans.ts. */
import type { Persona } from "./harness.ts";
import { assert, biometric, type Ctx, noticeKinds, type Plan } from "./plans.ts";

// The 002 plans keep the phone's persona in `c.s` so the runner's session-link marker finds it (State is in plans.ts).
// ---------- 002: org admin ----------

const HAL = { first: "Hal", last: "Admin" };
const IDA = { first: "Ida", last: "Admin" };
const OLGA = { first: "Olga", last: "Plain" };

/** League HCYFL and org Chargers (the operator's `league:create` and `org:create`). */
async function org(c: Ctx): Promise<void> {
  const league = await c.h.createLeague("HCYFL");
  c.s.orgId = await c.h.createOrg(league, "Chargers");
}
/** Hal (EMAIL) is the org's only admin, by the operator's first-admin invite. */
async function halSolo(c: Ctx): Promise<Persona> {
  await org(c);
  const hal = await c.h.firstAdmin(c.s.orgId, c.h.email("hal"), HAL);
  c.env.EMAIL = hal.email;
  c.s.hal = hal;
  return hal;
}
/** Ida (EMAIL2) is the first admin; Hal (EMAIL) joined as co-admin. */
async function duo(c: Ctx): Promise<void> {
  await org(c);
  const ida = await c.h.firstAdmin(c.s.orgId, c.h.email("ida"), IDA);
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

export const PLANS_002: Record<string, Plan> = {
  "admin-us1-04-guardian-unaffected": {
    seed: async (c) => {
      await halSolo(c);
      await c.h.createChild(c.s.hal);
      const olga = await c.h.adult(c.h.email("olga"), OLGA);
      c.env.EMAIL2 = olga.email;
      c.s.olga = olga;
    },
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

  "a11y-02-admin-tour": { seed: async (c) => void (await duo(c)) },
};
