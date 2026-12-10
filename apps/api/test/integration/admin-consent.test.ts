// areas: notices
/**
 * Admin notices are pushed only under their own consent (FR-020, Principle VII, contracts/push.md). The guardian
 * "yes" never lets an admin notice through and the reverse; the latest answer for the purpose wins. Tests-first:
 * `POST /v1/consent` for `admin_notices` and `app.dispatch_claim` per purpose do not exist yet.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import {
  ADMIN_WORDING,
  addCoAdminWithMfa,
  createOrg,
  expectError,
  GUARDIAN_WORDING,
  inviteCoAdmin,
  registerAdminPhone,
  registerGuardianPhone,
  setUpFirstAdmin,
} from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

const consent = (
  a: Actor,
  purpose: "admin_notices" | "guardian_notices",
  granted: boolean,
  wording?: string,
) =>
  a.post("/v1/consent", {
    installationId: a.installationId,
    channel: "push",
    purpose,
    granted,
    consentWordingVersion:
      wording ?? (purpose === "admin_notices" ? ADMIN_WORDING : GUARDIAN_WORDING),
  });

/** `target` (a co-admin who is also a guardian) is the recipient; `other` makes both kinds of notice for them. */
async function pair(tag: string) {
  const org = await createOrg(w);
  const other = await w.signIn(`cons-o-${tag}`);
  const target = await w.signIn(`cons-t-${tag}`);
  await setUpFirstAdmin(w, other, org.orgId);
  await addCoAdminWithMfa(other, org.orgId, target);
  const child = await w.createChild(target, { firstName: "Consentkid" });
  const guardian2 = await w.signIn(`cons-g-${tag}`);
  await w.addGuardian(child.id, target, guardian2, "father");
  return { org, other, target, childId: child.id, guardian2 };
}
/** An admin notice for `target`: someone invites a co-admin. A guardian notice: the other guardian edits the child. */
let n = 0;
const adminNotice = async (p: Awaited<ReturnType<typeof pair>>) =>
  void (await inviteCoAdmin(p.other, p.org.orgId, {
    email: `cons-${++n}-${Math.random().toString(36).slice(2, 7)}@example.test`,
  }));
const guardianNotice = async (p: Awaited<ReturnType<typeof pair>>) =>
  void (await p.guardian2.patch(`/v1/children/${p.childId}`, { firstName: `Edit${++n}` }));
const outboxStatuses = async (adultId: string) =>
  (
    await w.sql<{ kind: string; status: string }>(
      `select n.kind::text, o.status::text from app.push_outbox o join app.notice n on n.id = o.notice_id
        where n.recipient_adult_id = $1 and n.kind::text in ('admin_invite_sent', 'child_updated') order by o.id`,
      [adultId],
    )
  ).map((r) => `${r.kind}:${r.status}`);

describe("POST /v1/consent for admin notices [FR-020]", () => {
  it("records a yes and a no for the admin purpose, append-only, with the admin wording version", async () => {
    const a = await w.signIn("cons-rec");
    expect((await consent(a, "admin_notices", true)).status).toBe(204);
    expect((await consent(a, "admin_notices", false)).status).toBe(204);
    const rows = await w.sql<{ purpose: string; granted: boolean; wording_version: string }>(
      "select purpose::text, granted, wording_version from app.consent_event where adult_id = $1 order by id",
      [a.userId],
    );
    expect(rows).toEqual([
      { purpose: "admin_notices", granted: true, wording_version: ADMIN_WORDING },
      { purpose: "admin_notices", granted: false, wording_version: ADMIN_WORDING },
    ]);
    expect(
      await w.sql("select 1 from app.push_registration where adult_id = $1", [a.userId]),
    ).toHaveLength(0);
  });

  it("refuses the wrong wording, a guardian yes (001: the yes comes with the registration), another channel, no token", async () => {
    const a = await w.signIn("cons-bad");
    expectError(
      await consent(a, "admin_notices", true, GUARDIAN_WORDING),
      422,
      "validation_failed",
    );
    expectError(await consent(a, "guardian_notices", true), 422, "validation_failed");
    expectError(
      await consent(a, "guardian_notices", false, ADMIN_WORDING),
      422,
      "validation_failed",
    );
    expectError(
      await a.post("/v1/consent", {
        installationId: a.installationId,
        channel: "sms",
        purpose: "admin_notices",
        granted: true,
        consentWordingVersion: ADMIN_WORDING,
      }),
      422,
      "validation_failed",
    );
    expectError(
      await a.post(
        "/v1/consent",
        {
          installationId: a.installationId,
          channel: "push",
          purpose: "admin_notices",
          granted: true,
          consentWordingVersion: ADMIN_WORDING,
        },
        { token: null },
      ),
      401,
      "unauthenticated",
    );
    expect(
      await w.sql("select 1 from app.consent_event where adult_id = $1", [a.userId]),
    ).toHaveLength(0);
  });

  it("001's guardian 'no' still works unchanged", async () => {
    const a = await w.signIn("cons-g001");
    expect((await consent(a, "guardian_notices", false)).status).toBe(204);
  });
});

describe("purpose-correct dispatch [FR-020, Principle VII]", () => {
  it("guardian consent only: the guardian notice is sent, the admin notice is skipped_no_consent", async () => {
    const p = await pair("g-only");
    await registerGuardianPhone(p.target);
    await w.runDispatcher();
    w.push.clear();
    await adminNotice(p);
    await guardianNotice(p);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(1);
    expect(w.push.messages[0]?.to).toBe(p.target.pushToken);
    expect(await outboxStatuses(p.target.userId)).toEqual([
      "admin_invite_sent:skipped_no_consent",
      "child_updated:sent",
    ]);
  });

  it("admin consent only: the admin notice is sent, the guardian notice is skipped_no_consent", async () => {
    const p = await pair("a-only");
    await registerAdminPhone(p.target);
    await w.runDispatcher();
    w.push.clear();
    await adminNotice(p);
    await guardianNotice(p);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(1);
    expect(await outboxStatuses(p.target.userId)).toEqual([
      "admin_invite_sent:sent",
      "child_updated:skipped_no_consent",
    ]);
  });

  it("both consents: both are sent; no consent at all (a registration without any answer): neither", async () => {
    const both = await pair("both");
    await registerGuardianPhone(both.target);
    expect((await consent(both.target, "admin_notices", true)).status).toBe(204);
    await w.runDispatcher();
    w.push.clear();
    await adminNotice(both);
    await guardianNotice(both);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(2);

    const none = await pair("none");
    expect(
      (
        await none.target.put(`/v1/push-registrations/${none.target.installationId}`, {
          expoPushToken: none.target.pushToken,
          platform: "ios",
        })
      ).status,
    ).toBe(204);
    w.push.clear();
    await adminNotice(none);
    await guardianNotice(none);
    await w.runDispatcher();
    expect(w.push.messages).toEqual([]);
    expect(await outboxStatuses(none.target.userId)).toEqual([
      "admin_invite_sent:skipped_no_consent",
      "child_updated:skipped_no_consent",
    ]);
  });

  it("the latest answer wins per purpose: withdrawing admin consent stops admin pushes and leaves guardian pushes", async () => {
    const p = await pair("withdraw");
    await registerGuardianPhone(p.target);
    expect((await consent(p.target, "admin_notices", true)).status).toBe(204);
    expect((await consent(p.target, "admin_notices", false)).status).toBe(204);
    await w.runDispatcher();
    w.push.clear();
    await adminNotice(p);
    await guardianNotice(p);
    await w.runDispatcher();
    expect(await outboxStatuses(p.target.userId)).toEqual([
      "admin_invite_sent:skipped_no_consent",
      "child_updated:sent",
    ]);
    // and consenting again later restores admin pushes for new notices only
    expect((await consent(p.target, "admin_notices", true)).status).toBe(204);
    w.push.clear();
    await adminNotice(p);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(1);
  });

  it("a guardian 'no' does not touch admin consent, and an admin 'no' does not touch guardian consent", async () => {
    const p = await pair("independent");
    await registerGuardianPhone(p.target);
    expect((await consent(p.target, "admin_notices", true)).status).toBe(204);
    expect((await consent(p.target, "guardian_notices", false)).status).toBe(204); // switch the guardian side off
    await w.runDispatcher();
    w.push.clear();
    await adminNotice(p);
    await guardianNotice(p);
    await w.runDispatcher();
    expect(await outboxStatuses(p.target.userId)).toEqual([
      "admin_invite_sent:sent",
      "child_updated:skipped_no_consent",
    ]);
  });

  it("consent is per phone: a second installation without an answer gets nothing", async () => {
    const p = await pair("phones");
    await registerAdminPhone(p.target);
    const other = await w.secondSession(p.target);
    await other.put(`/v1/push-registrations/${other.installationId}`, {
      expoPushToken: other.pushToken,
      platform: "ios",
    });
    await w.runDispatcher();
    w.push.clear();
    await adminNotice(p);
    await w.runDispatcher();
    expect(w.push.messages.map((m) => m.to)).toEqual([p.target.pushToken]);
  });
});

describe("what an admin push carries [FR-019]", () => {
  it("only the constant text and the notice id: no org, league, person or kind", async () => {
    const p = await pair("text");
    await registerAdminPhone(p.target);
    await w.runDispatcher();
    w.push.clear();
    await adminNotice(p);
    await w.runDispatcher();
    expect(w.push.messages).toHaveLength(1);
    const text = JSON.stringify(w.push.messages[0]);
    for (const s of [
      p.org.orgName,
      p.org.leagueName,
      p.other.firstName,
      p.other.lastName,
      p.target.firstName,
      "admin_invite",
      p.other.email,
    ])
      expect(text).not.toContain(s);
    expect(w.push.messages[0]?.body).toBe("You have a new update.");
  });
});
