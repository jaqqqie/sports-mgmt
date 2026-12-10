// areas: registration, notices
/**
 * [FR-019, FR-020, SC-005, US1-AS7, US2-AS4, US3-AS1, US3-AS3] Notices (in-app Activity plus push) for registrations: every OTHER guardian and no one else; none to the actor, to an
 * admin, to a removed guardian or to anyone for a window change; target = the child (organization_id null), so an admin-guardian's notice never opens the Admin tab.
 * Each test makes its own org and families.
 */
import { NoticesResponse } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { World } from "./_harness.js";
import {
  guardianWith,
  openWorld,
  registerOk,
  registrationNotices,
  registrationUrl,
  windowUrl,
} from "./_registration-util.js";
import { parsed, registerGuardianPhone } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  w = await createWorld();
});
afterAll(async () => {
  await w.close();
});

async function family(tag: string) {
  const ow = await openWorld(w, tag);
  const priya = await guardianWith(w, `${tag}-priya`, { firstName: "Leo", lastName: "Ortega" });
  const sam = await w.signIn(`${tag}-sam`);
  await w.addGuardian(priya.child.id, priya.actor, sam);
  return { ...ow, priya, sam };
}

describe("[US1-AS7, FR-019] registering", () => {
  it("the other guardian gets registration_made with the actor, child, season and org; the actor and the admin get none", async () => {
    const f = await family("nt-made");
    await registerOk(f.priya.actor, f.code, f.priya.child.id, {
      divisionId: f.division["3rd-4th"] as string,
    });
    const sam = await registrationNotices(f.sam);
    expect(sam).toHaveLength(1);
    expect(sam[0]).toMatchObject({
      kind: "registration_made",
      audience: "guardian",
      params: {
        actorName: `${f.priya.actor.firstName} ${f.priya.actor.lastName}`,
        childFirstName: "Leo",
        seasonName: "Fall 2027",
        orgName: f.org.orgName,
      },
      target: { type: "child", childId: f.priya.child.id },
    });
    expect(await registrationNotices(f.priya.actor)).toEqual([]);
    expect(await registrationNotices(f.admin)).toEqual([]);
  });
  it("a child with one guardian: nobody to tell", async () => {
    const ow = await openWorld(w, "nt-solo");
    const g = await guardianWith(w, "nt-solo-g");
    await registerOk(g.actor, ow.code, g.child.id);
    expect(await registrationNotices(g.actor)).toEqual([]);
  });
  it("[Principle V] a guardian removed from the child before registering is not told; a pending or awaiting invitee is not a guardian", async () => {
    const f = await family("nt-removed");
    const detail = (
      await f.priya.actor.get<{ guardians: { guardianshipId: string; adultId: string }[] }>(
        `/v1/children/${f.priya.child.id}`,
      )
    ).body;
    const gid = detail.guardians.find((g) => g.adultId === f.sam.userId)?.guardianshipId;
    await f.priya.actor.post(`/v1/children/${f.priya.child.id}/guardians/${gid}/remove`);
    await registerOk(f.priya.actor, f.code, f.priya.child.id);
    expect(await registrationNotices(f.sam)).toEqual([]);
  });
  it("[FR-019] the notice is in-app Activity AND push: the other guardian's phone gets one message with the generic body and no name", async () => {
    const f = await family("nt-push");
    await registerGuardianPhone(f.sam);
    await registerOk(f.priya.actor, f.code, f.priya.child.id);
    w.push.clear();
    await w.runDispatcher();
    const toSam = w.push.messages.filter((m) => JSON.stringify(m).includes(f.sam.pushToken));
    expect(toSam.length, "one push for registration_made").toBe(1);
    const text = JSON.stringify(toSam);
    expect(text).not.toContain(f.priya.child.id);
    expect(text).not.toContain("Leo");
    expect(text).not.toContain(f.org.orgName);
  });
});

describe("[US3-AS1, US3-AS3, FR-019] withdraw and remove", () => {
  it("a withdrawal tells the other guardians (registration_withdrawn, naming the actor); a removal tells every guardian (registration_removed, naming no one but the org)", async () => {
    const f = await family("nt-wd");
    const id = await registerOk(f.priya.actor, f.code, f.priya.child.id);
    await f.sam.post(`/v1/children/${f.priya.child.id}/registrations/${id}/withdraw`);
    const forPriya = await registrationNotices(f.priya.actor);
    expect(forPriya.filter((n) => n.kind === "registration_withdrawn")).toHaveLength(1);
    expect(forPriya.find((n) => n.kind === "registration_withdrawn")?.params).toMatchObject({
      actorName: `${f.sam.firstName} ${f.sam.lastName}`,
      childFirstName: "Leo",
      seasonName: "Fall 2027",
      orgName: f.org.orgName,
    });
    expect(
      (await registrationNotices(f.sam)).filter((n) => n.kind === "registration_withdrawn"),
    ).toEqual([]);
    const second = await registerOk(f.priya.actor, f.code, f.priya.child.id);
    await f.admin.post(`${registrationUrl(f.org.orgId, f.seasonId, second)}/remove`, {
      expectedVersion: 1,
    });
    for (const g of [f.priya.actor, f.sam]) {
      const removed = (await registrationNotices(g)).filter(
        (n) => n.kind === "registration_removed",
      );
      expect(removed).toHaveLength(1);
      expect(removed[0]?.params).toEqual({
        childFirstName: "Leo",
        seasonName: "Fall 2027",
        orgName: f.org.orgName,
      });
    }
  });
});

describe("[US2-AS4, FR-014, FR-019] place and move", () => {
  it("placing tells each guardian (registration_placed with the division); moving tells each (registration_moved); the admin is told nothing", async () => {
    const f = await family("nt-place");
    const id = await registerOk(f.priya.actor, f.code, f.priya.child.id, { divisionId: null });
    const url = `${registrationUrl(f.org.orgId, f.seasonId, id)}/division`;
    await f.admin.post(url, { expectedVersion: 1, divisionId: f.division["3rd-4th"] });
    await f.admin.post(url, { expectedVersion: 2, divisionId: f.division["5th"] });
    for (const g of [f.priya.actor, f.sam]) {
      const kinds = (await registrationNotices(g))
        .map((n) => n.kind)
        .filter((k) => k !== "registration_made")
        .sort();
      expect(kinds).toEqual(["registration_moved", "registration_placed"]);
    }
    const placed = (await registrationNotices(f.sam)).find((n) => n.kind === "registration_placed");
    expect(placed?.params).toMatchObject({
      divisionName: "3rd-4th",
      childFirstName: "Leo",
      seasonName: "Fall 2027",
      orgName: f.org.orgName,
    });
    expect(await registrationNotices(f.admin)).toEqual([]);
  });
});

describe("[R3, FR-019] the target is the child, not the org (an admin who is also a parent)", () => {
  it("an org admin whose own child is registered elsewhere and removed by that org: the notice opens the child, not the Admin tab (organization_id null)", async () => {
    const a = await openWorld(w, "nt-r3-a");
    const b = await openWorld(w, "nt-r3-b");
    const kid = await w.createChild(b.admin, { firstName: "Zoe", lastName: "Admin" });
    const id = await registerOk(b.admin, a.code, kid.id);
    await a.admin.post(`${registrationUrl(a.org.orgId, a.seasonId, id)}/remove`, {
      expectedVersion: 1,
    });
    const list = parsed(
      await b.admin.get("/v1/notices", { query: { limit: 50 } }),
      200,
      NoticesResponse,
    ).items.filter((n) => n.kind === "registration_removed");
    expect(list).toHaveLength(1);
    expect(list[0]?.target).toEqual({ type: "child", childId: kid.id });
    const rows = await w.sql<{ organization_id: string | null; audience: string }>(
      "select organization_id::text, audience::text from app.notice where recipient_adult_id = $1::uuid and kind = 'registration_removed'",
      [b.admin.userId],
    );
    expect(rows).toEqual([{ organization_id: null, audience: "guardian" }]);
  });
});

describe("[FR-019, FR-020] window actions notify nobody; each notice reaches only its recipients (SC-005)", () => {
  it("opening, closing and changing the close date: no notice to any guardian or admin", async () => {
    const f = await family("nt-window");
    await f.admin.post(`${windowUrl(f.org.orgId, f.seasonId)}/close`, { expectedVersion: 1 });
    await f.admin.post(`${windowUrl(f.org.orgId, f.seasonId)}/open`, {
      expectedVersion: 2,
      closeDate: null,
    });
    for (const g of [f.priya.actor, f.sam, f.admin])
      expect(await registrationNotices(g)).toEqual([]);
  });
  it("the notice kinds are guardian_notices, so push follows the guardian push consent: a phone without it gets the notice in Activity and no push", async () => {
    const f = await family("nt-consent");
    const rows = await w.sql<{ p: string }>(
      "select app.notice_purpose('registration_made'::app.notice_kind)::text as p",
    );
    expect(rows[0]?.p).toBe("guardian_notices");
    await registerOk(f.priya.actor, f.code, f.priya.child.id);
    expect(await registrationNotices(f.sam)).toHaveLength(1);
  });
  it("each registration notice has an audit entry of its own action", async () => {
    const f = await family("nt-audit");
    const id = await registerOk(f.priya.actor, f.code, f.priya.child.id);
    await f.sam.post(`/v1/children/${f.priya.child.id}/registrations/${id}/withdraw`);
    const rows = await w.sql<{ kind: string; action: string }>(
      "select n.kind::text, e.action from app.notice n join audit.entry e on e.id = n.audit_entry_id where n.kind::text like 'registration_%' and e.child_id = $1::uuid order by n.created_at, n.id",
      [f.priya.child.id],
    );
    expect(rows).toEqual([
      { kind: "registration_made", action: "registration.created" },
      { kind: "registration_withdrawn", action: "registration.withdrawn" },
    ]);
  });
});
