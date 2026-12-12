/**
 * [US3-AS9, US4-AS5, US5-AS4, FR-013] Notice detail for the four schedule targets (`@/app/(tabs)/home/activity/[noticeId]`).
 * team_event / child_event -> `notice-open-event` ("Open event"); team_schedule / child_schedule -> `notice-open-schedule`
 * ("Open schedule"); each opens the contracts' route and marks the team so Back returns to Activity. The sentence is the
 * schedule sentence.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import NoticeDetail from "@/app/(tabs)/home/activity/[noticeId]";
import { consumeOrigin } from "@/features/notices/origin";
import { newApi, press, textOf } from "../_support";
import { aliceMe, notice } from "../fixtures";
import { renderApp } from "../render";

const NID = "b0000000-0000-4000-8000-000000000001";
const TEAM = "e1000000-0000-4000-8000-000000000001";
const EVENT = "ee000000-0000-4000-8000-000000000001";
const CHILD = "c1111111-0000-4000-8000-000000000001";

const mk = (kind: string, target: Record<string, unknown>): NoticeItem =>
  notice({
    id: NID,
    kind: kind as never,
    audience: kind.startsWith("staff") ? "subject" : "guardian",
    params: {
      orgName: "Boerne Youth Chargers",
      teamName: "3rd–4th Navy",
      eventKind: "practice",
      eventDate: "2027-09-14",
      startTime: "18:00",
      eventCount: 1,
    } as never,
    target: target as never,
  } as never);

const open = (n: NoticeItem) =>
  renderApp(<NoticeDetail />, {
    api: newApi({ me: aliceMe, notices: [n] }),
    params: { noticeId: n.id },
  });

describe("[US3-AS9] the schedule sentence and the targets", () => {
  it("reads the schedule sentence", async () => {
    const r = await open(
      mk("schedule_event_added", { type: "child_schedule", childId: CHILD, teamId: TEAM }),
    );
    expect(textOf(r.byTestId("notice-sentence"))).toBe(
      "Boerne Youth Chargers added a practice to 3rd–4th Navy's schedule: Tue, Sep 14, 6:00 PM.",
    );
  });

  it.each([
    [
      "staff_schedule_event_changed",
      { type: "team_event", teamId: TEAM, eventId: EVENT },
      "notice-open-event",
      `/(tabs)/admin/teams/${TEAM}/events/${EVENT}`,
    ],
    [
      "staff_schedule_event_added",
      { type: "team_schedule", teamId: TEAM },
      "notice-open-schedule",
      `/(tabs)/admin/teams/${TEAM}/schedule`,
    ],
    [
      "schedule_event_cancelled",
      { type: "child_event", childId: CHILD, teamId: TEAM, eventId: EVENT },
      "notice-open-event",
      `/(tabs)/kids/${CHILD}/teams/${TEAM}/events/${EVENT}`,
    ],
    [
      "schedule_event_added",
      { type: "child_schedule", childId: CHILD, teamId: TEAM },
      "notice-open-schedule",
      `/(tabs)/kids/${CHILD}/teams/${TEAM}/schedule`,
    ],
  ])("%s shows %s and opens %s", async (kind, target, id, href) => {
    const r = await open(mk(kind, target));
    await press(r, id);
    expect(r.router.lastHref()).toBe(href);
    expect(consumeOrigin(TEAM)).toBe("activity");
  });

  it("a notice with no target shows neither button", async () => {
    const r = await open(mk("schedule_event_removed", { type: "none" }));
    expect(r.queryByTestId("notice-open-event")).toBeNull();
    expect(r.queryByTestId("notice-open-schedule")).toBeNull();
  });
});
