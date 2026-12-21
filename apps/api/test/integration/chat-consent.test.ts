// areas: chat, notices
/**
 * [FR-017, Principle VII, ADR 0009 amended, plan gate Q5, quickstart step 6] Consent for chat pushes. The wording that names chat is a new
 * version per purpose (guardian v2, staff v3 / invite.v3, admin v2); a chat push goes out only on a phone whose LATEST answer is a yes under one
 * of them, decided at send. Chat-report notices follow the notice rule of any admin/guardian/staff notice: any version of the purpose counts.
 * `GET /v1/chat/consent-asks` tells the app which questions to ask, in the order guardian, staff, admin. A "no" under the chat wording ends the
 * ask and the purpose; schedule pushes of staff on the old wording keep working.
 */
import { PUSH_BODY, STAFF_PUSH_BODIES } from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  adminV3,
  type ChatWorld,
  chatWorld,
  consentAsks,
  dispatched,
  fullName,
  guardianV2,
  oldConsent,
  outboxForPost,
  pushConsent,
  report,
  sendOk,
  sentTo,
  staffV3,
  statusFor,
} from "./_chat-util.js";
import type { Actor, World } from "./_harness.js";
import { coachOf, D34, enrol, NAVY, putOn } from "./_roster-util.js";
import { addOk, adminScope, changeOk, practiceBody } from "./_schedule-util.js";
import { addCoAdmin, assignStaff, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

let cw: ChatWorld;
beforeAll(async () => {
  cw = await chatWorld(w, "cco");
}, 300_000);

const asks = async (a: Actor): Promise<string[]> => {
  const res = await consentAsks(a);
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return (res.body as { asks: string[] }).asks;
};
const got = (a: Actor) => sentTo(w, a);

describe("[FR-017, research R7] consent-asks: which questions, in which order, until they are answered", () => {
  it("a guardian is asked the guardian question; a coach the staff one; an admin only once they have posted; a stranger nothing", async () => {
    expect(await asks(cw.tanya)).toEqual(["guardian_notices"]);
    expect(await asks(cw.luis)).toEqual(["staff_notices"]);
    expect(await asks(cw.marcus)).toEqual([]);
    await sendOk(cw.marcus, cw.navy, "admin joins the chat");
    expect(await asks(cw.marcus)).toEqual(["admin_notices"]);
    const nobody = await w.signIn("cco-nobody");
    expect(await asks(nobody)).toEqual([]);
  });

  it("an adult who is a guardian, a coach and an admin who posted is asked all three, guardian first, then staff, then admin", async () => {
    const mix = await w.signIn("cco-mix", {
      profile: { firstName: "Mina", lastName: "Cross", phone: "+15125550171" },
    });
    await addCoAdmin(cw.admin, cw.org.orgId, mix);
    await w.addGuardian(cw.tess.childId, cw.tanya, mix);
    await assignStaff(
      cw.admin,
      cw.org.orgId,
      cw.seasonId,
      cw.team["3rd–4th White"] as string,
      mix.userId,
      "assistant",
    );
    expect(await asks(mix)).toEqual(["guardian_notices", "staff_notices"]);
    await sendOk(mix, cw.gold, "admin post in Gold");
    expect(await asks(mix)).toEqual(["guardian_notices", "staff_notices", "admin_notices"]);
    // answered one by one, each leaves the list; the order of the rest does not change
    await guardianV2(mix); // a guardian's yes comes with the registration; /v1/consent takes only their no
    expect(await asks(mix)).toEqual(["staff_notices", "admin_notices"]);
    await pushConsent(mix, "staff_notices", "push.staff_notices.v3");
    await pushConsent(mix, "admin_notices", "push.admin_notices.v3");
    expect(await asks(mix)).toEqual([]);
  });

  it("an answer under the OLD wording does not end the ask (v1 guardian, v2 staff, v1 admin); the chat wording does, a yes or a no", async () => {
    await oldConsent(w, cw.tanya, "guardian_notices", "push.guardian_notices.v1");
    expect(await asks(cw.tanya)).toEqual(["guardian_notices"]);
    await oldConsent(w, cw.kendra, "staff_notices", "push.staff_notices.v2");
    expect(await asks(cw.kendra)).toEqual(["staff_notices"]);
    await oldConsent(w, cw.marcus, "admin_notices", "push.admin_notices.v1");
    expect(await asks(cw.marcus)).toEqual(["admin_notices"]);
    // a "no" under the chat wording ends the question too
    await pushConsent(cw.rob, "guardian_notices", "push.guardian_notices.v2", false);
    expect(await asks(cw.rob)).toEqual([]);
    await guardianV2(cw.tanya);
    expect(await asks(cw.tanya)).toEqual([]);
    await staffV3(cw.kendra);
    expect(await asks(cw.kendra)).toEqual([]);
    await adminV3(cw.marcus);
    expect(await asks(cw.marcus)).toEqual([]);
  });

  it("the invite wording counts as the staff answer (invite.v3); a bad installation id is 422", async () => {
    const vera = (
      await coachOf(w, cw, "cco-vera", NAVY, "assistant", { firstName: "Vera", lastName: "Hall" })
    ).coach;
    expect(await asks(vera)).toEqual(["staff_notices"]);
    await pushConsent(vera, "staff_notices", "push.staff_notices.invite.v3");
    expect(await asks(vera)).toEqual([]);
    const bad = await vera.get("/v1/chat/consent-asks", {
      query: { installationId: "not-a-uuid" },
    });
    expect(bad.status).toBe(422);
  });
});

describe("[FR-017, Principle VII] what each answer does to chat pushes, decided at send", () => {
  it("a guardian on v1 is skipped_no_consent; after the v2 answer the next post is sent", async () => {
    const gil = await w.signIn("cco-gil", {
      profile: { firstName: "Gil", lastName: "Moss", phone: "+15125550172" },
    });
    const kid = await enrol(w, cw, gil, { first: "Gia", last: "Moss", grade: "3", division: D34 });
    await putOn(cw, kid.registrationId, NAVY);
    await oldConsent(w, gil, "guardian_notices", "push.guardian_notices.v1");
    let first = "";
    await dispatched(w, async () => {
      first = (await sendOk(cw.luis, cw.navy, "first, while gil is on v1")).postId;
    });
    expect(statusFor(await outboxForPost(w, first), gil)).toEqual(["skipped_no_consent"]);
    expect(got(gil)).toEqual([]);
    await guardianV2(gil);
    let second = "";
    await dispatched(w, async () => {
      second = (await sendOk(cw.luis, cw.navy, "second, after gil said yes to v2")).postId;
    });
    expect(got(gil)).toHaveLength(1);
    expect(got(gil)[0]?.data).toEqual({ v: 1, chatPostId: second });
    expect(statusFor(await outboxForPost(w, second), gil)).toEqual(["sent"]);
  });

  it("a 'no' under the chat wording stops the purpose; the opt-out through DELETE ?optOut=true records push.guardian_notices.v2", async () => {
    const hanna = await w.signIn("cco-hanna", {
      profile: { firstName: "Hanna", lastName: "Lowe", phone: "+15125550173" },
    });
    const kid = await enrol(w, cw, hanna, {
      first: "Hal",
      last: "Lowe",
      grade: "4",
      division: D34,
    });
    await putOn(cw, kid.registrationId, NAVY);
    await guardianV2(hanna);
    await dispatched(w, async () => {
      await sendOk(cw.luis, cw.navy, "hanna gets this one");
    });
    expect(got(hanna)).toHaveLength(1);
    const out = await hanna.delete(`/v1/push-registrations/${hanna.installationId}`, {
      query: { optOut: "true" },
    });
    expect(out.status, JSON.stringify(out.body)).toBe(204);
    const latest = await w.sql<{ wording_version: string; granted: boolean; purpose: string }>(
      "select wording_version, granted, purpose::text from app.consent_event where adult_id = $1::uuid and channel = 'push' order by id desc limit 1",
      [hanna.userId],
    );
    expect(latest[0]).toMatchObject({
      wording_version: "push.guardian_notices.v2",
      granted: false,
      purpose: "guardian_notices",
    });
    let p = "";
    await dispatched(w, async () => {
      p = (await sendOk(cw.luis, cw.navy, "hanna opted out")).postId;
    });
    expect(got(hanna)).toEqual([]);
    expect(statusFor(await outboxForPost(w, p), hanna)).not.toContain("sent");
  });

  it("[ADR 0009] a coach on staff v2 gets no chat push (skipped_no_consent) but still gets the schedule pushes; on v3 and on invite.v3 both", async () => {
    const v2 = (
      await coachOf(w, cw, "cco-v2", NAVY, "assistant", { firstName: "Vi", lastName: "Two" })
    ).coach;
    const v3 = (
      await coachOf(w, cw, "cco-v3", NAVY, "assistant", { firstName: "Vo", lastName: "Three" })
    ).coach;
    const inv = (
      await coachOf(w, cw, "cco-inv", NAVY, "assistant", { firstName: "Ivy", lastName: "Invite" })
    ).coach;
    await oldConsent(w, v2, "staff_notices", "push.staff_notices.v2");
    await staffV3(v3);
    await pushConsent(inv, "staff_notices", "push.staff_notices.invite.v3");
    const scope = adminScope(cw, cw.navy);
    const day = shiftIso(cw.today, 12);
    const eventId = (await addOk(cw.admin, scope, practiceBody(day))).out.eventIds[0] as string;
    let post = "";
    await dispatched(w, async () => {
      post = (await sendOk(cw.luis, cw.navy, "chat for everyone")).postId;
      await changeOk(cw.admin, scope, eventId, 1, { location: "Field 9" });
    });
    expect(statusFor(await outboxForPost(w, post), v2)).toEqual(["skipped_no_consent"]);
    for (const [who, label] of [
      [v2, "v2"],
      [v3, "v3"],
      [inv, "invite.v3"],
    ] as const) {
      const chat = got(who).filter((m) => "chatPostId" in m.data);
      const schedule = got(who).filter((m) => "noticeId" in m.data);
      expect(schedule, `${label}: the schedule push`).toHaveLength(1);
      expect(schedule[0]?.body).toBe(STAFF_PUSH_BODIES.staff_schedule_event_changed);
      expect(chat, `${label}: the chat push`).toHaveLength(label === "v2" ? 0 : 1);
      for (const m of chat) expect(m.body).toBe(PUSH_BODY);
    }
  });

  it("an admin who posted, on admin v1: skipped_no_consent; after admin v3 (026): sent; an old v2 yes also still sends", async () => {
    // hal posted in Navy as an admin; his phone is on the old wording
    await sendOk(cw.hal, cw.navy, "hal has posted");
    await oldConsent(w, cw.hal, "admin_notices", "push.admin_notices.v1");
    let a = "";
    await dispatched(w, async () => {
      a = (await sendOk(cw.luis, cw.navy, "while hal is on v1")).postId;
    });
    expect(statusFor(await outboxForPost(w, a), cw.hal)).toEqual(["skipped_no_consent"]);
    expect(got(cw.hal)).toEqual([]);
    await adminV3(cw.hal);
    let b = "";
    await dispatched(w, async () => {
      b = (await sendOk(cw.luis, cw.navy, "after hal said yes to v3")).postId;
    });
    expect(statusFor(await outboxForPost(w, b), cw.hal)).toEqual(["sent"]);
    expect(got(cw.hal)).toHaveLength(1);
    // 026: a phone still on the v2 wording (recorded before v3 existed) keeps getting chat pushes: v3 named less, not more.
    await oldConsent(w, cw.hal, "admin_notices", "push.admin_notices.v2");
    let c = "";
    await dispatched(w, async () => {
      c = (await sendOk(cw.luis, cw.navy, "hal is back on v2")).postId;
    });
    expect(statusFor(await outboxForPost(w, c), cw.hal)).toEqual(["sent"]);
  });
});

describe("[plan gate Q5] report notices follow the notice rule: any version of the purpose counts", () => {
  it("an admin on admin_notices v1 is sent the 'reported' push, and a reporter on guardian v1 is sent the 'closed' push, with the constant body only", async () => {
    // marcus is on admin v1 and has posted; kendra's post is reported by tanya (guardian)
    await oldConsent(w, cw.marcus, "admin_notices", "push.admin_notices.v1");
    await oldConsent(w, cw.tanya, "guardian_notices", "push.guardian_notices.v1");
    const p = await sendOk(cw.kendra, cw.navy, "report notice target");
    const reportId = crypto.randomUUID();
    await dispatched(w, async () => {
      expect((await report(cw.tanya, p.postId, reportId, "bad")).status).toBe(201);
    });
    const toMarcus = got(cw.marcus);
    expect(toMarcus, "admin on v1 still gets the report notice").toHaveLength(1);
    expect(toMarcus[0]?.body).toBe(PUSH_BODY);
    expect(Object.keys(toMarcus[0]?.data ?? {}).sort()).toEqual(["noticeId", "v"]);
    expect(JSON.stringify(toMarcus[0])).not.toContain(fullName(cw.kendra));
    await dispatched(w, async () => {
      const close = await cw.hal.post(
        `/v1/admin/orgs/${cw.org.orgId}/chat-reports/${reportId}/close`,
        { expectedVersion: 1 },
      );
      expect(close.status, JSON.stringify(close.body)).toBe(200);
    });
    const toTanya = got(cw.tanya);
    expect(toTanya, "guardian on v1 still gets the closed notice").toHaveLength(1);
    expect(toTanya[0]?.body).toBe(PUSH_BODY);
  });
});
