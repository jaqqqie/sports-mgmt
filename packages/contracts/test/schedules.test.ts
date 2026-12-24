import { describe, expect, it } from "vitest";
import {
  AddEventsRequest,
  AddEventsResponse,
  API_ERROR_CODES,
  ApiErrorSchema,
  CancelEventRequest,
  ChangedWas,
  ChangeEventRequest,
  ChildSchedulesResponse,
  EventDetail,
  EventForm,
  EventPatch,
  HTTP_STATUS_BY_ERROR_CODE,
  LOCATION_MAX,
  NOTES_MAX,
  NOTICE_KINDS,
  NoticeItem,
  NoticeParams,
  NoticesResponse,
  NoticeTarget,
  OPPONENT_MAX,
  ORG_AUDIT_ACTIONS,
  OrgActivityItem,
  PERMISSION_KEYS,
  PINNED_NOTICES_MAX,
  PreviewPracticesResponse,
  PUSH_BODY,
  PushMessage,
  pushBodyFor,
  REASON_TEXT_MAX,
  RecordConsentRequest,
  RepeatRule,
  SCHEDULE_PUSH_WORDINGS,
  SCHEDULE_REPEAT_MAX,
  ScheduleEvent,
  SEASON_SCHEDULE_PAGE,
  SeasonSchedule,
  SeasonScheduleRow,
  SM_CODES,
  SM_MAPPING,
  STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION,
  STAFF_PUSH_BODIES,
  STAFF_PUSH_CONSENT_WORDING_VERSION,
  TeamSchedule,
  TimeOfDay,
} from "../src/index.js";

// 011 (specs/011-schedules T002; contracts/api.md "New file", "Changed schemas", "Errors", "Wording"). Written before the
// contracts lane (T040-T043); every case names the requirement it pins. Written in 011's own file so no existing test churns.

// No @types/node in this package: a v4-shaped id from Math.random is enough for schema parsing.
const uuid = () =>
  "xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () =>
    Math.floor(Math.random() * 16).toString(16),
  );
const at = "2027-09-06T15:00:00.000Z";

const practice = () => ({
  id: uuid(),
  version: 1,
  kind: "practice" as const,
  date: "2027-09-07",
  startTime: "18:00",
  endTime: "19:30",
  arriveTime: null,
  location: "Boerne City Park, Field 3",
  opponent: null,
  homeAway: null,
  notes: null,
  cancelled: null,
  changed: null,
  ended: false,
});
const game = () => ({
  ...practice(),
  kind: "game" as const,
  date: "2027-09-11",
  startTime: "09:00",
  endTime: "10:30",
  arriveTime: "08:15",
  location: "Champion HS Stadium",
  opponent: "Helotes Hawks",
  homeAway: "home" as const,
});

/** `path:message` of every issue, so a refinement is pinned by what it names. */
const issues = (r: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) => (r.error?.issues ?? []).map((i) => `${i.path.join(".")}:${i.message}`);

const base = {
  addId: uuid(),
  startTime: "18:00",
  endTime: "19:30",
  arriveTime: null,
  location: "Boerne City Park, Field 3",
  notes: null,
};
const singlePractice = () => ({ ...base, kind: "practice", date: "2027-09-14", repeat: null });
const singleGame = () => ({
  ...base,
  kind: "game",
  date: "2027-09-11",
  startTime: "09:00",
  endTime: "10:30",
  arriveTime: "08:15",
  location: "Champion HS Stadium",
  opponent: "Helotes Hawks",
  homeAway: "home",
  repeat: null,
});
const rule = { firstDate: "2027-09-07", untilDate: "2027-11-11", weekdays: [2, 4] };
const repeatPractice = () => ({ ...base, kind: "practice", repeat: rule });

describe("constants [FR-001, FR-003, R23, R27]", () => {
  it("the configured limits", () => {
    expect([
      SCHEDULE_REPEAT_MAX,
      SEASON_SCHEDULE_PAGE,
      LOCATION_MAX,
      OPPONENT_MAX,
      NOTES_MAX,
      REASON_TEXT_MAX,
    ]).toEqual([120, 200, 120, 60, 500, 60]);
    expect(PINNED_NOTICES_MAX).toBe(20);
  });
});

describe("TimeOfDay [FR-002, ADR 0013 amendment]", () => {
  it.each(["00:00", "06:00", "18:00", "23:59"])("accepts %s", (t) => {
    expect(TimeOfDay.safeParse(t).success).toBe(true);
  });
  it.each(["24:00", "6:00", "18:60", "18:00:00", "1800", "", "6 PM"])("refuses %s", (t) => {
    expect(TimeOfDay.safeParse(t).success).toBe(false);
  });
});

describe("ScheduleEvent and SeasonScheduleRow are strict [FR-009, FR-010, SC-005]", () => {
  it("parses a practice, a game, a cancelled one and one with a Changed mark", () => {
    expect(ScheduleEvent.safeParse(practice()).success).toBe(true);
    expect(ScheduleEvent.safeParse(game()).success).toBe(true);
    expect(
      ScheduleEvent.safeParse({
        ...practice(),
        cancelled: { reason: "other", reasonText: "Field flooded" },
      }).success,
    ).toBe(true);
    expect(
      ScheduleEvent.safeParse({ ...game(), changed: { was: { startTime: "10:00" } } }).success,
    ).toBe(true);
  });
  it.each(["createdBy", "startsAt", "updatedByAdultId", "addId", "createdAt"])(
    "refuses the extra key %s (who added it, an instant, a timestamp)",
    (key) => {
      expect(ScheduleEvent.safeParse(practice()).success).toBe(true); // positive control
      expect(ScheduleEvent.safeParse({ ...practice(), [key]: "x" }).success).toBe(false);
    },
  );
  it("the Changed mark names only date, time and place fields", () => {
    expect(
      ChangedWas.safeParse({ date: "2027-09-11", arriveTime: null, location: "Tivy HS" }).success,
    ).toBe(true);
    expect(ChangedWas.safeParse({ opponent: "Hawks" }).success).toBe(false);
    expect(ChangedWas.safeParse({ notes: "x" }).success).toBe(false);
  });
  it("an event needs a version of at least 1 and a known kind and reason", () => {
    expect(ScheduleEvent.safeParse({ ...practice(), version: 0 }).success).toBe(false);
    expect(ScheduleEvent.safeParse({ ...practice(), kind: "scrimmage" }).success).toBe(false);
    expect(
      ScheduleEvent.safeParse({ ...practice(), cancelled: { reason: "rain", reasonText: null } })
        .success,
    ).toBe(false);
  });
  const row = () => ({
    ...practice(),
    team: { id: uuid(), name: "3rd–4th Navy" },
    division: { id: uuid(), name: "3rd–4th" },
  });
  it("a season schedule row is an event plus its team and division, and nothing else", () => {
    expect(SeasonScheduleRow.safeParse(row()).success).toBe(true);
    expect(SeasonScheduleRow.safeParse({ ...row(), createdBy: "x" }).success).toBe(false);
    expect(SeasonScheduleRow.safeParse({ ...row(), startsAt: at }).success).toBe(false);
    expect(SeasonScheduleRow.safeParse({ ...row(), team: undefined }).success).toBe(false);
  });
  it("SeasonSchedule's counts follow the filters and carry no cancelled-or-past mix-up", () => {
    const s = {
      org: { id: uuid(), name: "Boerne Youth Chargers" },
      season: { id: uuid(), name: "Fall 2027", archived: false },
      today: "2027-09-06",
      divisions: [
        {
          id: uuid(),
          name: "3rd–4th",
          teams: [{ id: uuid(), name: "3rd–4th Navy", archived: false }],
        },
      ],
      counts: { toCome: 28, cancelledToCome: 1, past: 0 },
      items: [row()],
      nextCursor: null,
    };
    expect(SeasonSchedule.safeParse(s).success).toBe(true);
    expect(
      SeasonSchedule.safeParse({ ...s, counts: { toCome: 28, cancelledToCome: 1 } }).success,
    ).toBe(false);
  });
});

describe("AddEventsRequest [FR-001, FR-003, US1-AS2..AS6]", () => {
  it("accepts a game, a single practice and a repeating practice", () => {
    expect(AddEventsRequest.safeParse(singleGame()).success).toBe(true);
    expect(AddEventsRequest.safeParse(singlePractice()).success).toBe(true);
    expect(AddEventsRequest.safeParse(repeatPractice()).success).toBe(true);
  });
  it("a repeat on a game is refused: practice_only", () => {
    const r = AddEventsRequest.safeParse({ ...singleGame(), date: undefined, repeat: rule });
    expect(r.success).toBe(false);
    expect(issues(r)).toContain("repeat:practice_only");
  });
  it("a date with a repeat is refused: not_allowed", () => {
    const r = AddEventsRequest.safeParse({ ...repeatPractice(), date: "2027-09-14" });
    expect(r.success).toBe(false);
    expect(issues(r)).toContain("date:not_allowed");
  });
  it("no date without a repeat is refused: required", () => {
    const r = AddEventsRequest.safeParse({ ...singlePractice(), date: undefined });
    expect(r.success).toBe(false);
    expect(issues(r)).toContain("date:required");
  });
  it("a game needs an opponent and Home or Away", () => {
    const noOpp = AddEventsRequest.safeParse({ ...singleGame(), opponent: undefined });
    expect(issues(noOpp)).toContain("opponent:required");
    const noHome = AddEventsRequest.safeParse({ ...singleGame(), homeAway: undefined });
    expect(issues(noHome)).toContain("homeAway:required");
    expect(AddEventsRequest.safeParse(singleGame()).success).toBe(true); // control
  });
  it("a practice takes neither an opponent nor Home or Away", () => {
    const withOpp = AddEventsRequest.safeParse({ ...singlePractice(), opponent: "Hawks" });
    expect(issues(withOpp)).toContain("opponent:not_allowed");
    const withHome = AddEventsRequest.safeParse({ ...singlePractice(), homeAway: "home" });
    expect(issues(withHome)).toContain("opponent:not_allowed");
  });
  it("free text is trimmed, required where needed, and capped", () => {
    const loc = (location: string) => AddEventsRequest.safeParse({ ...singlePractice(), location });
    expect(loc("x".repeat(LOCATION_MAX)).success).toBe(true);
    expect(loc("x".repeat(LOCATION_MAX + 1)).success).toBe(false);
    expect(loc("   ").success).toBe(false);
    const trimmed = loc("  Boerne City Park  ");
    expect(trimmed.success && trimmed.data.location).toBe("Boerne City Park");
    const opp = (opponent: string) => AddEventsRequest.safeParse({ ...singleGame(), opponent });
    expect(opp("x".repeat(OPPONENT_MAX)).success).toBe(true);
    expect(opp("x".repeat(OPPONENT_MAX + 1)).success).toBe(false);
    const notes = (n: string | null) =>
      AddEventsRequest.safeParse({ ...singlePractice(), notes: n });
    expect(notes("x".repeat(NOTES_MAX)).success).toBe(true);
    expect(notes("x".repeat(NOTES_MAX + 1)).success).toBe(false);
    expect(notes(null).success).toBe(true);
  });
  it("addId is a uuid and the times are HH:MM", () => {
    expect(AddEventsRequest.safeParse({ ...singlePractice(), addId: "not-a-uuid" }).success).toBe(
      false,
    );
    expect(AddEventsRequest.safeParse({ ...singlePractice(), startTime: "6:00 PM" }).success).toBe(
      false,
    );
  });
});

describe("RepeatRule [FR-003]", () => {
  it("accepts distinct ISO weekdays 1..7", () => {
    expect(RepeatRule.safeParse(rule).success).toBe(true);
    expect(RepeatRule.safeParse({ ...rule, weekdays: [1, 2, 3, 4, 5, 6, 7] }).success).toBe(true);
  });
  it("refuses a duplicate weekday, none, and values outside 1..7", () => {
    const dup = RepeatRule.safeParse({ ...rule, weekdays: [2, 2] });
    expect(dup.success).toBe(false);
    expect(issues(dup).join()).toContain("duplicate weekday");
    expect(RepeatRule.safeParse({ ...rule, weekdays: [] }).success).toBe(false);
    expect(RepeatRule.safeParse({ ...rule, weekdays: [0] }).success).toBe(false);
    expect(RepeatRule.safeParse({ ...rule, weekdays: [8] }).success).toBe(false);
    expect(RepeatRule.safeParse({ ...rule, weekdays: [1.5] }).success).toBe(false);
  });
});

describe("CancelEventRequest: Other needs its text and no other reason takes one [FR-005, US3-AS3]", () => {
  const v = { expectedVersion: 1 };
  it("lightning with no text; other with text", () => {
    expect(
      CancelEventRequest.safeParse({ ...v, reason: "lightning", reasonText: null }).success,
    ).toBe(true);
    expect(
      CancelEventRequest.safeParse({ ...v, reason: "other", reasonText: "Field flooded" }).success,
    ).toBe(true);
    for (const reason of ["weather", "lightning", "heat", "field_closed"]) {
      expect(CancelEventRequest.safeParse({ ...v, reason, reasonText: null }).success).toBe(true);
    }
  });
  it("other without text is refused, naming reasonText", () => {
    const r = CancelEventRequest.safeParse({ ...v, reason: "other", reasonText: null });
    expect(r.success).toBe(false);
    expect(issues(r)).toContain("reasonText:required_for_other");
  });
  it("text with any other reason is refused", () => {
    const r = CancelEventRequest.safeParse({ ...v, reason: "heat", reasonText: "very hot" });
    expect(r.success).toBe(false);
    expect(issues(r)).toContain("reasonText:required_for_other");
  });
  it("the text is trimmed, non-empty and at most 60 characters", () => {
    const t = (reasonText: string) =>
      CancelEventRequest.safeParse({ ...v, reason: "other", reasonText });
    expect(t("x".repeat(REASON_TEXT_MAX)).success).toBe(true);
    expect(t("x".repeat(REASON_TEXT_MAX + 1)).success).toBe(false);
    expect(t("   ").success).toBe(false);
  });
  it("needs expectedVersion >= 1", () => {
    expect(
      CancelEventRequest.safeParse({ expectedVersion: 0, reason: "heat", reasonText: null })
        .success,
    ).toBe(false);
  });
});

describe("EventPatch and ChangeEventRequest [FR-005, FR-006]", () => {
  it("an empty patch is refused", () => {
    expect(EventPatch.safeParse({}).success).toBe(false);
    expect(ChangeEventRequest.safeParse({ expectedVersion: 1, patch: {} }).success).toBe(false);
  });
  it("any one field is enough, and null clears Arrive by and the notes", () => {
    expect(EventPatch.safeParse({ startTime: "11:00" }).success).toBe(true);
    expect(EventPatch.safeParse({ arriveTime: null }).success).toBe(true);
    expect(EventPatch.safeParse({ notes: null }).success).toBe(true);
    expect(
      ChangeEventRequest.safeParse({ expectedVersion: 2, patch: { location: "Tivy HS, Field 2" } })
        .success,
    ).toBe(true);
  });
  it("a field keeps its own rules", () => {
    expect(EventPatch.safeParse({ startTime: "25:00" }).success).toBe(false);
    expect(EventPatch.safeParse({ location: "" }).success).toBe(false);
    expect(EventPatch.safeParse({ homeAway: "neutral" }).success).toBe(false);
  });
});

describe("PushMessage interruptionLevel [FR-015, R15]", () => {
  const msg = () => ({
    to: "ExponentPushToken[abc]",
    title: "Sports",
    body: PUSH_BODY,
    data: { v: 1, noticeId: uuid() },
    sound: "default",
    priority: "high",
    ttl: 604800,
    channelId: "notices",
  });
  it("is optional: absent parses, time-sensitive parses", () => {
    expect(PushMessage.safeParse(msg()).success).toBe(true);
    expect(PushMessage.safeParse({ ...msg(), interruptionLevel: "time-sensitive" }).success).toBe(
      true,
    );
  });
  it.each(["active", "passive", "critical", "urgent", ""])(
    "refuses interruptionLevel %j",
    (level) => {
      expect(PushMessage.safeParse({ ...msg(), interruptionLevel: "time-sensitive" }).success).toBe(
        true,
      ); // control: the key exists
      expect(PushMessage.safeParse({ ...msg(), interruptionLevel: level }).success).toBe(false);
    },
  );
  it("is still strict: another key is refused", () => {
    expect(PushMessage.safeParse({ ...msg(), interruptionLevel: "time-sensitive" }).success).toBe(
      true,
    ); // control
    expect(
      PushMessage.safeParse({ ...msg(), interruptionLevel: "time-sensitive", badge: 1 }).success,
    ).toBe(false);
  });
});

describe("push bodies [FR-016]", () => {
  it("the four staff schedule bodies, verbatim", () => {
    expect(STAFF_PUSH_BODIES.staff_schedule_event_added).toBe(
      "A team event was added. Open the app to see it.",
    );
    expect(STAFF_PUSH_BODIES.staff_schedule_event_changed).toBe(
      "A team event was changed. Open the app to see it.",
    );
    expect(STAFF_PUSH_BODIES.staff_schedule_event_cancelled).toBe(
      "A team event was cancelled. Open the app to see it.",
    );
    expect(STAFF_PUSH_BODIES.staff_schedule_event_removed).toBe(
      "A team event was removed. Open the app to see it.",
    );
  });
  it("pushBodyFor: staff schedule kinds get their body, guardian schedule kinds the constant", () => {
    expect(pushBodyFor("staff_schedule_event_cancelled")).toBe(
      "A team event was cancelled. Open the app to see it.",
    );
    for (const k of ["added", "changed", "cancelled", "removed"] as const) {
      expect(pushBodyFor(`schedule_event_${k}`)).toBe(PUSH_BODY);
    }
    expect(PUSH_BODY).toBe("You have a new update.");
  });
  it("no staff schedule body carries a name, team or time (ADR 0008)", () => {
    for (const k of ["added", "changed", "cancelled", "removed"] as const) {
      expect(STAFF_PUSH_BODIES[`staff_schedule_event_${k}`]).not.toMatch(
        /\d|Navy|Gold|Coach|Luis|AM|PM/,
      );
    }
  });
});

describe("consent wording versions [FR-016, R13, P62]", () => {
  it("the staff constants are v3, and SCHEDULE_PUSH_WORDINGS lists the four that cover schedules", () => {
    expect(STAFF_PUSH_CONSENT_WORDING_VERSION).toBe("push.staff_notices.v3");
    expect(STAFF_INVITE_PUSH_CONSENT_WORDING_VERSION).toBe("push.staff_notices.invite.v3");
    expect([...SCHEDULE_PUSH_WORDINGS]).toEqual([
      "push.staff_notices.v2",
      "push.staff_notices.invite.v2",
      "push.staff_notices.v3",
      "push.staff_notices.invite.v3",
    ]);
  });
  const staff = (consentWordingVersion: string) => ({
    installationId: uuid(),
    channel: "push",
    purpose: "staff_notices",
    granted: true,
    consentWordingVersion,
  });
  it.each([
    "push.staff_notices.v3",
    "push.staff_notices.invite.v3",
    "push.staff_notices.invite_org.v2",
  ])("the API accepts %s", (version) => {
    expect(RecordConsentRequest.safeParse(staff(version)).success).toBe(true);
  });
  it.each([
    "push.staff_notices.v1",
    "push.staff_notices.invite.v1",
    "push.staff_notices.v2",
    "push.staff_notices.invite.v2",
    "push.staff_notices.invite_org.v1",
  ])("the API no longer accepts %s", (version) => {
    expect(RecordConsentRequest.safeParse(staff("push.staff_notices.v3")).success).toBe(true); // control
    expect(RecordConsentRequest.safeParse(staff(version)).success).toBe(false);
  });
});

describe("notices [FR-013, FR-014, FR-015, R16, R17]", () => {
  it("the eight kinds are appended, guardian kinds then staff kinds", () => {
    expect(NOTICE_KINDS.slice(-19, -11)).toEqual([
      "schedule_event_added",
      "schedule_event_changed",
      "schedule_event_cancelled",
      "schedule_event_removed",
      "staff_schedule_event_added",
      "staff_schedule_event_changed",
      "staff_schedule_event_cancelled",
      "staff_schedule_event_removed",
    ]);
  });
  it("the four permissions are appended in enum order", () => {
    const at = PERMISSION_KEYS.indexOf("schedules.read");
    expect(PERMISSION_KEYS.slice(at, at + 4)).toEqual([
      "schedules.read",
      "schedules.manage",
      "own_team_schedules.read",
      "own_team_practices.manage",
    ]);
  });
  it("the four audit actions are appended", () => {
    const at = ORG_AUDIT_ACTIONS.indexOf("team_event.added");
    expect(ORG_AUDIT_ACTIONS.slice(at, at + 4)).toEqual([
      "team_event.added",
      "team_event.changed",
      "team_event.cancelled",
      "team_event.deleted",
    ]);
  });
  const teamId = uuid();
  const childId = uuid();
  const eventId = uuid();
  const item = (over: Record<string, unknown> = {}) => ({
    id: uuid(),
    kind: "schedule_event_changed",
    audience: "guardian",
    createdAt: at,
    readAt: null,
    childId,
    inviteId: null,
    organizationId: null,
    adminInviteId: null,
    params: { orgName: "Boerne Youth Chargers", teamName: "3rd–4th Gold", eventKind: "game" },
    target: { type: "child_event", childId, teamId, eventId },
    ...over,
  });
  it("a NoticeItem without urgent still parses; with urgent true or false it parses; anything else does not", () => {
    expect(NoticeItem.safeParse(item()).success).toBe(true);
    expect(NoticeItem.safeParse(item({ urgent: true })).success).toBe(true);
    expect(NoticeItem.safeParse(item({ urgent: false })).success).toBe(true);
    expect(NoticeItem.safeParse(item({ urgent: "yes" })).success).toBe(false);
  });
  it("the four new targets", () => {
    const shapes = [
      { type: "team_event", teamId, eventId },
      { type: "team_schedule", teamId },
      { type: "child_event", childId, teamId, eventId },
      { type: "child_schedule", childId, teamId },
    ];
    for (const s of shapes) expect(NoticeTarget.safeParse(s).success).toBe(true);
    expect(NoticeTarget.safeParse({ type: "team_event", teamId }).success).toBe(false);
    expect(NoticeTarget.safeParse({ type: "child_event", teamId, eventId }).success).toBe(false);
    expect(NoticeTarget.safeParse({ type: "child_schedule", childId }).success).toBe(false);
    expect(NoticeTarget.safeParse({ type: "none" }).success).toBe(true); // 006's own shapes stay
  });
  it("the ten new notice params, and nothing outside the whitelist", () => {
    const full = {
      orgName: "Boerne Youth Chargers",
      teamName: "3rd–4th Gold",
      actorName: "Luis Ortega",
      actorRoleLabel: "Coach",
      eventKind: "practice",
      eventDate: "2027-09-14",
      startTime: "18:00",
      opponent: "Helotes Hawks",
      eventCount: 20,
      cancelReason: "other",
      cancelReasonText: "Field flooded",
      changes: {
        fields: ["startTime"],
        was: { startTime: "10:00" },
        now: { startTime: "11:00" },
      },
      childFirstNames: ["Leo", "Mia"],
    };
    expect(NoticeParams.safeParse(full).success).toBe(true);
    expect(NoticeParams.safeParse({ ...full, phone: "+14155550101" }).success).toBe(false);
    expect(NoticeParams.safeParse({ ...full, dateOfBirth: "2018-03-14" }).success).toBe(false);
    expect(NoticeParams.safeParse({ ...full, eventCount: 0 }).success).toBe(false);
    expect(NoticeParams.safeParse({ ...full, childFirstNames: [] }).success).toBe(false);
    expect(
      NoticeParams.safeParse({ ...full, changes: { ...full.changes, fields: [] } }).success,
    ).toBe(false);
    expect(
      NoticeParams.safeParse({ ...full, changes: { ...full.changes, fields: ["notes"] } }).success,
    ).toBe(false);
    expect(
      NoticeParams.safeParse({ ...full, changes: { ...full.changes, extra: 1 } }).success,
    ).toBe(false);
    expect(NoticeParams.safeParse({ ...full, cancelReason: "rain" }).success).toBe(false);
  });
  it("NoticesResponse with pinned (at most 20) and without", () => {
    const withoutPinned = { items: [item()], nextCursor: null };
    expect(NoticesResponse.safeParse(withoutPinned).success).toBe(true);
    expect(NoticesResponse.safeParse({ ...withoutPinned, pinned: [] }).success).toBe(true);
    const n = (k: number) => Array.from({ length: k }, () => item({ urgent: true }));
    expect(NoticesResponse.safeParse({ ...withoutPinned, pinned: n(20) }).success).toBe(true);
    expect(NoticesResponse.safeParse({ ...withoutPinned, pinned: n(21) }).success).toBe(false);
  });
  it("OrgActivityItem.schedule carries the team, kind, count, date and reason, and is optional", () => {
    const schedule = OrgActivityItem.shape.schedule;
    expect(schedule.safeParse(undefined).success).toBe(true);
    const ok = {
      teamName: "3rd–4th Navy",
      eventKind: "practice",
      eventCount: 1,
      eventDate: "2027-09-09",
      reason: "lightning",
      reasonText: null,
    };
    expect(schedule.safeParse(ok).success).toBe(true);
    expect(schedule.safeParse({ ...ok, eventCount: 0 }).success).toBe(false);
    expect(schedule.safeParse({ ...ok, eventKind: "meeting" }).success).toBe(false);
  });
});

describe("errors SM047-SM050 [FR-005, FR-012, contracts 'Errors']", () => {
  const rows = [
    ["SM047", "team_has_events"],
    ["SM048", "season_events_outside"],
    ["SM049", "event_ended"],
    ["SM050", "event_cancelled"],
  ] as const;
  it.each(rows)("%s is %s, a 409", (sm, code) => {
    expect(SM_CODES).toContain(sm);
    expect(SM_MAPPING[sm]).toEqual({ name: code, code, status: 409 });
    expect(API_ERROR_CODES).toContain(code);
    expect(HTTP_STATUS_BY_ERROR_CODE[code]).toBe(409);
  });
  it("the list has no gap", () => {
    SM_CODES.forEach((c, i) => {
      expect(c).toBe(`SM${String(i + 1).padStart(3, "0")}`);
    });
  });
  it("ApiErrorSchema.error.eventCount is a count of at least 1", () => {
    const e = (eventCount: number) => ({
      error: { code: "team_has_events", message: "x", eventCount },
    });
    expect(ApiErrorSchema.safeParse(e(3)).success).toBe(true);
    expect(ApiErrorSchema.safeParse(e(0)).success).toBe(false);
    expect(ApiErrorSchema.safeParse({ error: { code: "event_ended", message: "x" } }).success).toBe(
      true,
    );
    expect(
      ApiErrorSchema.safeParse({
        error: {
          code: "validation_failed",
          message: "x",
          fields: { untilDate: "too_many" },
          eventCount: 136,
        },
      }).success,
    ).toBe(true);
  });
});

describe("the other new shapes [contracts 'New file']", () => {
  it("PreviewPracticesResponse: a count, the first and last dates, and an issue from the list", () => {
    const ok = { count: 20, firstDate: "2027-09-07", lastDate: "2027-11-11", issue: null };
    expect(PreviewPracticesResponse.safeParse(ok).success).toBe(true);
    expect(
      PreviewPracticesResponse.safeParse({
        count: 136,
        firstDate: "2027-08-03",
        lastDate: "2027-11-14",
        issue: "too_many",
      }).success,
    ).toBe(true);
    expect(
      PreviewPracticesResponse.safeParse({
        count: 0,
        firstDate: null,
        lastDate: null,
        issue: "no_dates",
      }).success,
    ).toBe(true);
    expect(PreviewPracticesResponse.safeParse({ ...ok, issue: "whatever" }).success).toBe(false);
    for (const issue of [
      "before_season_start",
      "after_season_end",
      "before_first",
      "no_dates",
      "too_many",
      "past",
    ]) {
      expect(PreviewPracticesResponse.safeParse({ ...ok, issue }).success).toBe(true);
    }
  });
  it("AddEventsResponse needs at least one event", () => {
    const ok = {
      added: { kind: "practice", count: 20, firstDate: "2027-09-07", lastDate: "2027-11-11" },
      replayed: false,
      eventIds: [uuid()],
    };
    expect(AddEventsResponse.safeParse(ok).success).toBe(true);
    expect(AddEventsResponse.safeParse({ ...ok, eventIds: [] }).success).toBe(false);
    expect(AddEventsResponse.safeParse({ ...ok, added: { ...ok.added, count: 0 } }).success).toBe(
      false,
    );
  });
  it("EventForm offers at most five locations", () => {
    const f = (n: number) => ({
      org: { id: uuid(), name: "Boerne Youth Chargers" },
      team: { id: uuid(), name: "3rd–4th Navy" },
      season: { id: uuid(), name: "Fall 2027", startDate: "2027-08-03", endDate: "2027-11-14" },
      today: "2027-09-06",
      locations: Array.from({ length: n }, (_, i) => `Field ${i}`),
      can: { addGame: true, addPractice: true },
    });
    expect(EventForm.safeParse(f(5)).success).toBe(true);
    expect(EventForm.safeParse(f(6)).success).toBe(false);
  });
  it("EventDetail for a coach or guardian: history and audience are null", () => {
    const d = {
      event: practice(),
      org: { id: uuid(), name: "Boerne Youth Chargers" },
      team: { id: uuid(), name: "3rd–4th Navy", archived: false },
      division: { id: uuid(), name: "3rd–4th" },
      season: {
        id: uuid(),
        name: "Fall 2027",
        startDate: "2027-08-03",
        endDate: "2027-11-14",
        archived: false,
      },
      today: "2027-09-06",
      withinDay: false,
      can: { edit: false, cancel: false, delete: false },
      noticeActor: null,
      audience: null,
      history: null,
    };
    expect(EventDetail.safeParse(d).success).toBe(true);
    expect(EventDetail.safeParse({ ...d, history: undefined }).success).toBe(false); // null, never absent
    expect(
      EventDetail.safeParse({
        ...d,
        noticeActor: { name: "Luis Ortega", roleLabel: "Coach" },
        audience: { playerCount: 5, coachCount: 2 },
      }).success,
    ).toBe(true);
  });
  it("TeamSchedule keeps upcoming and past apart, and every event strict", () => {
    const t = (over: Record<string, unknown> = {}) => ({
      org: { id: uuid(), name: "Boerne Youth Chargers" },
      team: { id: uuid(), name: "3rd–4th Navy", archived: false },
      division: { id: uuid(), name: "3rd–4th" },
      season: {
        id: uuid(),
        name: "Fall 2027",
        startDate: "2027-08-03",
        endDate: "2027-11-14",
        archived: false,
      },
      today: "2027-09-06",
      counts: { toCome: 28, gamesToCome: 9, cancelledToCome: 1, past: 0 },
      upcoming: [practice()],
      past: null,
      can: { addGame: true, addPractice: true },
      ...over,
    });
    expect(TeamSchedule.safeParse(t()).success).toBe(true);
    expect(TeamSchedule.safeParse(t({ past: [] })).success).toBe(true);
    expect(
      TeamSchedule.safeParse(t({ upcoming: [{ ...practice(), createdBy: "x" }] })).success,
    ).toBe(false);
    expect(
      TeamSchedule.safeParse(t({ counts: { toCome: 28, gamesToCome: 9, cancelledToCome: 1 } }))
        .success,
    ).toBe(false);
  });
  it("ChildSchedulesResponse: the Next box's next, nextOpen and hasPast", () => {
    const ok = {
      items: [
        {
          registrationId: uuid(),
          team: { id: uuid(), name: "3rd–4th Navy" },
          next: practice(),
          nextOpen: null,
          hasPast: false,
        },
      ],
    };
    expect(ChildSchedulesResponse.safeParse(ok).success).toBe(true);
    expect(
      ChildSchedulesResponse.safeParse({
        items: [
          { registrationId: uuid(), team: { id: uuid(), name: "x" }, next: null, nextOpen: null },
        ],
      }).success,
    ).toBe(false);
  });
});
