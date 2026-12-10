// areas: schedules, notices
/**
 * [FR-015, FR-016, US5-6, Principle VII, ADR 0008, ADR 0009] Push for schedule notices, through the real dispatcher with the fake sender:
 *  - guardians get `PUSH_BODY` only; coaches get the four `STAFF_PUSH_BODIES` for schedule kinds;
 *  - an urgent notice is sent with `interruptionLevel: "time-sensitive"`, a non-urgent one has no such key;
 *  - a coach whose latest consent is `push.staff_notices.v1` gets no schedule push (`skipped_no_consent`) and still gets `staff_assigned`;
 *    v3 and invite.v3 are sent, and so is v2 inserted through SQL (R6); a later v3 answer turns it on;
 *  - an opt-out (staff or guardian) stops it, as `skipped_no_consent`;
 *  - no name, team, place or time is in any message.
 */
import {
  PUSH_BODY,
  PUSH_CONSENT_WORDING_VERSION,
  PushMessage,
  STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION,
  STAFF_PUSH_BODIES,
  STAFF_PUSH_CONSENT_WORDING_VERSION,
} from "@sm/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Actor, World } from "./_harness.js";
import { coachOf } from "./_roster-util.js";
import {
  addCoaches,
  addFamilies,
  addOk,
  adminScope,
  cancelOk,
  changeOk,
  consentV1,
  consentV2,
  deleteOk,
  type Families,
  GOLD,
  guardianPhone,
  NAVY,
  outboxStatuses,
  PARK3,
  practiceBody,
  type ScheduleWorld,
  scheduleNotices,
  scheduleWorld,
  soonSlot,
  staffConsent,
} from "./_schedule-util.js";
import { assignStaff, shiftIso } from "./_util.js";
import { createWorld } from "./setup.js";

let w: World;
beforeAll(async () => {
  let t = Date.now();
  w = await createWorld({ limiterNow: () => (t += 1000) });
});
afterAll(async () => {
  await w.close();
});

let sw: ScheduleWorld;
let fam: Families;
let luis: Actor; // staff consent v1
let kendra: Actor; // v3
let vera: Actor; // invite.v3
let olin: Actor; // v3, then opted out
let wes: Actor; // v2, inserted through SQL (the API refuses v2 now; R6: v2 still covers schedules)
const N = () => adminScope(sw, sw.team[NAVY] as string);
const date = (n: number) => shiftIso(sw.today, n);
const sentTo = (a: Actor) => w.push.messages.filter((m) => m.to === a.pushToken);

/** Let the dispatcher finish what is pending, forget it, run `act`, dispatch again. */
async function dispatched(act: () => Promise<void>) {
  await w.runDispatcher();
  w.push.clear();
  await act();
  await w.runDispatcher();
}
const latestOf = async (a: Actor, kind: string) =>
  (await scheduleNotices(a)).find((n) => n.kind === kind);

beforeAll(async () => {
  sw = await scheduleWorld(w, "sp", { teams: [NAVY, GOLD] });
  fam = await addFamilies(w, sw, "sp");
  const c = await addCoaches(w, sw, "sp", ["luis", "kendra"]);
  luis = c.luis as Actor;
  kendra = c.kendra as Actor;
  vera = (
    await coachOf(w, sw, "sp-vera", NAVY, "assistant", { firstName: "Vera", lastName: "Hall" })
  ).coach;
  olin = (
    await coachOf(w, sw, "sp-olin", NAVY, "assistant", { firstName: "Olin", lastName: "Burke" })
  ).coach;
  wes = (await coachOf(w, sw, "sp-wes", NAVY, "assistant", { firstName: "Wes", lastName: "Lund" }))
    .coach;
  await consentV1(w, luis);
  await staffConsent(kendra, STAFF_PUSH_CONSENT_WORDING_VERSION);
  await staffConsent(vera, STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION);
  await staffConsent(olin, STAFF_PUSH_CONSENT_WORDING_VERSION);
  await consentV2(w, wes);
  await guardianPhone(fam.alice);
  await guardianPhone(fam.bob);
  const off = await fam.bob.post("/v1/consent", {
    installationId: fam.bob.installationId,
    channel: "push",
    purpose: "guardian_notices",
    granted: false,
    consentWordingVersion: PUSH_CONSENT_WORDING_VERSION,
  });
  expect(off.status, JSON.stringify(off.body)).toBe(204);
  await staffConsent(olin, STAFF_PUSH_CONSENT_WORDING_VERSION, false); // the latest answer is "no"
}, 300_000);

describe("[FR-016, US5-6, ADR 0008] who is sent what", () => {
  it("a non-urgent change: the guardian gets 'You have a new update.', coaches on v3, invite.v3 and (through SQL) v2 the changed body; no time-sensitive key anywhere", async () => {
    const id = (await addOk(sw.admin, N(), practiceBody(date(10)))).out.eventIds[0] as string;
    await dispatched(async () => {
      await changeOk(sw.admin, N(), id, 1, { location: "Field 9" });
    });
    const toAlice = sentTo(fam.alice);
    expect(toAlice).toHaveLength(1);
    expect(PushMessage.safeParse(toAlice[0]).success).toBe(true);
    expect(toAlice[0]?.body).toBe(PUSH_BODY);
    for (const coach of [kendra, vera, wes]) {
      const m = sentTo(coach);
      expect(m, coach.label).toHaveLength(1);
      expect(m[0]?.body).toBe(STAFF_PUSH_BODIES.staff_schedule_event_changed);
    }
    for (const m of w.push.messages) {
      expect(m).not.toHaveProperty("interruptionLevel");
      expect(Object.keys(m.data).sort()).toEqual(["noticeId", "v"]);
    }
    // the actor, the other team's family and the people who said no get nothing
    expect(sentTo(sw.admin)).toEqual([]);
    expect(sentTo(fam.priya)).toEqual([]);
  });

  it("each of the four kinds has its own coach body, and the guardian's is the same sentence every time", async () => {
    const cases: [keyof typeof STAFF_PUSH_BODIES, (id: string) => Promise<void>][] = [
      [
        "staff_schedule_event_changed",
        async (id) => void (await changeOk(sw.admin, N(), id, 1, { location: "Field 8" })),
      ],
      [
        "staff_schedule_event_cancelled",
        async (id) => void (await cancelOk(sw.admin, N(), id, 1, "weather")),
      ],
      ["staff_schedule_event_removed", async (id) => deleteOk(sw.admin, N(), id, 1)],
    ];
    let offset = 20;
    for (const [kind, act] of cases) {
      const id = (await addOk(sw.admin, N(), practiceBody(date(offset++)))).out
        .eventIds[0] as string;
      await dispatched(() => act(id));
      expect(
        sentTo(kendra).map((m) => m.body),
        kind,
      ).toEqual([STAFF_PUSH_BODIES[kind]]);
      expect(
        sentTo(fam.alice).map((m) => m.body),
        kind,
      ).toEqual([PUSH_BODY]);
    }
    // an add
    await dispatched(async () => void (await addOk(sw.admin, N(), practiceBody(date(30)))));
    expect(sentTo(kendra).map((m) => m.body)).toEqual([
      STAFF_PUSH_BODIES.staff_schedule_event_added,
    ]);
    expect(sentTo(fam.alice).map((m) => m.body)).toEqual([PUSH_BODY]);
    expect(STAFF_PUSH_BODIES.staff_schedule_event_added).toContain("Open the app to see it.");
  });

  it("[FR-015] an urgent cancellation is sent time-sensitive to the guardian and the coaches; the add of the same event was not", async () => {
    const slot = soonSlot();
    let id = "";
    await dispatched(async () => {
      id = (
        await addOk(
          sw.admin,
          N(),
          practiceBody(slot.date, { startTime: slot.startTime, endTime: slot.endTime }),
        )
      ).out.eventIds[0] as string;
    });
    for (const m of w.push.messages) expect(m).not.toHaveProperty("interruptionLevel"); // adding is never urgent
    await dispatched(async () => {
      await cancelOk(sw.admin, N(), id, 1, "lightning");
    });
    for (const who of [fam.alice, kendra, vera]) {
      const m = sentTo(who);
      expect(m, who.label).toHaveLength(1);
      expect(m[0]?.interruptionLevel).toBe("time-sensitive");
      expect(PushMessage.safeParse(m[0]).success).toBe(true);
    }
    expect(sentTo(fam.alice)[0]?.body).toBe(PUSH_BODY);
    expect(sentTo(kendra)[0]?.body).toBe(STAFF_PUSH_BODIES.staff_schedule_event_cancelled);
  });
});

describe("[FR-016, ADR 0009] consent decides", () => {
  it("a coach on the 006 wording (v1): the schedule notice is in Activity but skipped_no_consent; nothing reaches the sender", async () => {
    await dispatched(async () => void (await addOk(sw.admin, N(), practiceBody(date(40)))));
    const n = await latestOf(luis, "staff_schedule_event_added");
    expect(n, "the notice is there").toBeDefined();
    expect(sentTo(luis)).toEqual([]);
    expect(await outboxStatuses(w, n?.id as string)).toEqual(["skipped_no_consent"]);
    // the others on the same save were sent
    expect(
      await outboxStatuses(w, (await latestOf(kendra, "staff_schedule_event_added"))?.id as string),
    ).toEqual(["sent"]);
    expect(
      await outboxStatuses(w, (await latestOf(vera, "staff_schedule_event_added"))?.id as string),
    ).toEqual(["sent"]);
  });

  it("v1 still covers 006's own notices: assigning Luis to Gold sends staff_assigned", async () => {
    await dispatched(async () => {
      await assignStaff(
        sw.admin,
        sw.org.orgId,
        sw.seasonId,
        sw.team[GOLD] as string,
        luis.userId,
        "assistant",
      );
    });
    const m = sentTo(luis);
    expect(m).toHaveLength(1);
    expect(m[0]?.body).toBe(STAFF_PUSH_BODIES.staff_assigned);
    const assigned = (
      await w.sql<{ id: string }>(
        "select id from app.notice where recipient_adult_id = $1::uuid and kind::text = 'staff_assigned' order by created_at desc limit 1",
        [luis.userId],
      )
    )[0];
    expect(await outboxStatuses(w, assigned?.id as string)).toEqual(["sent"]);
  });

  it("an opt-out stops both: Olin (staff) and Bob (guardian) get the notice and no push (skipped_no_consent)", async () => {
    await dispatched(async () => void (await addOk(sw.admin, N(), practiceBody(date(41)))));
    expect(sentTo(olin)).toEqual([]);
    expect(sentTo(fam.bob)).toEqual([]);
    const staff = await latestOf(olin, "staff_schedule_event_added");
    const guardian = await latestOf(fam.bob, "schedule_event_added");
    expect(staff).toBeDefined();
    expect(guardian).toBeDefined();
    expect(await outboxStatuses(w, staff?.id as string)).toEqual(["skipped_no_consent"]);
    expect(await outboxStatuses(w, guardian?.id as string)).toEqual(["skipped_no_consent"]);
    // the same save reached the people who agreed
    expect(sentTo(fam.alice)).toHaveLength(1);
    expect(sentTo(kendra)).toHaveLength(1);
  });

  it("answering v3 later turns schedule pushes on from the next save", async () => {
    await staffConsent(luis, STAFF_PUSH_CONSENT_WORDING_VERSION);
    await dispatched(async () => void (await addOk(sw.admin, N(), practiceBody(date(42)))));
    expect(sentTo(luis).map((m) => m.body)).toEqual([STAFF_PUSH_BODIES.staff_schedule_event_added]);
  });
});

describe("[ADR 0008] nothing about the event is in a message", () => {
  it("no organization, team, child, coach, place, opponent, date or time appears in any message of any kind", async () => {
    const slot = soonSlot();
    await dispatched(async () => {
      const id = (
        await addOk(
          sw.admin,
          N(),
          practiceBody(slot.date, {
            startTime: slot.startTime,
            endTime: slot.endTime,
            location: "Zebra Meadow",
            notes: "Bring cones",
          }),
        )
      ).out.eventIds[0] as string;
      await changeOk(sw.admin, N(), id, 1, { location: "Quokka Court" });
      await cancelOk(sw.admin, N(), id, 2, "other", "Goats on the field");
    });
    expect(w.push.messages.length).toBeGreaterThanOrEqual(6);
    // the push token is random text and not part of what the message says
    const text = JSON.stringify(w.push.messages.map(({ to: _to, ...rest }) => rest));
    for (const secret of [
      sw.org.orgName,
      sw.org.leagueName,
      NAVY,
      "Navy",
      PARK3,
      "Zebra Meadow",
      "Quokka Court",
      "Goats",
      "cones",
      "Ann",
      "Ben",
      "Cal",
      "Luis",
      "Kendra",
      slot.date,
      slot.startTime,
      "Helotes",
      sw.admin.firstName,
      sw.admin.email,
    ])
      expect(text, secret).not.toContain(secret);
    for (const m of w.push.messages) expect(PushMessage.safeParse(m).success).toBe(true);
  });
});
