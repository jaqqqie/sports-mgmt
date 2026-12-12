/**
 * [US3-AS9, US5-AS4, US5-AS5, FR-015, FR-016, SC-006, XI] Activity with urgent schedule notices (`@/app/(tabs)/home/activity/index`).
 * Wording and behavior (contracts/api.md "Wording" row "Activity row", "Notices", "Routes"): `GET /v1/notices` answers `pinned` (unread urgent, newest first, first
 * page only) and `items` without them; the pinned rows come first under NO extra heading; an urgent row shows the visible label `Urgent`, and its accessibility label
 * reads `Urgent. Unread. <sentence>, <time>`; a guardian's schedule notice has the subtitle `<Leo> · <time>` (`Leo and Mia · <time>` for two children); opening an urgent
 * notice reads it, and on the next load the row sits in its place by time, still marked `Urgent`. Tapping a row opens the target's route (contracts "Routes"),
 * after `markOpenedFromActivity(teamId)` so Back returns to Activity: team_event -> `/(tabs)/admin/teams/<team>/events/<event>`, team_schedule -> `/(tabs)/admin/teams/<team>/schedule`,
 * child_event -> `/(tabs)/kids/<child>/teams/<team>/events/<event>`, child_schedule -> `/(tabs)/kids/<child>/teams/<team>/schedule`.
 * Data: the base fake's notices through `pinnedNotices` (`fake-api/schedules.ts`: the first-page rule of the real API), items cast `as never` for the fields the contracts add.
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (activity-pinned, notice-row-<id>, notice-urgent-<id>, notice-subtitle-<id>).
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import Activity from "@/app/(tabs)/home/activity/index";
import { consumeOrigin } from "@/features/notices/origin";
import { itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { EV, pinnedNotices, ID as SID } from "../fake-api/schedules";
import { aliceMe, notice } from "../fixtures";
import { renderApp } from "../render";
import { expectTapTargets, headersIn, labelOf, spoken, testIdsIn } from "../schedules-support";

const nid = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TEAM = SID.navy;
const CHILD = SID.child;
const at = (hhmm: string) => `2027-09-07T${hhmm}:00.000Z`;
/** The clock text the row shows for an instant, in the phone's zone (as `formatWhen`'s clock). */
const clock = (iso: string) => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const ORG = "Boerne Youth Chargers";
const cancelled = (id: number, over: Record<string, unknown> = {}): NoticeItem =>
  notice({
    id: nid(id),
    kind: "schedule_event_cancelled",
    audience: "guardian",
    childId: CHILD,
    createdAt: at("16:52"),
    params: {
      orgName: ORG,
      teamName: "3rd–4th Navy",
      eventKind: "practice",
      eventDate: "2027-09-07",
      startTime: "18:00",
      cancelReason: "lightning",
      childFirstNames: ["Leo"],
    },
    target: { type: "child_event", childId: CHILD, teamId: TEAM, eventId: EV(1) },
    urgent: true,
    ...over,
  } as never);
const plain = (id: number, createdAt: string): NoticeItem =>
  notice({ id: nid(id), createdAt, kind: "child_updated" });

const open = (notices: NoticeItem[]) => {
  const api = pinnedNotices(newApi({ me: aliceMe, notices }));
  return renderApp(<Activity />, { api }).then((r) => ({ r, api }));
};
const order = (r: Awaited<ReturnType<typeof open>>["r"]) =>
  r.view
    .queryAllByTestId(/^notice-row-/)
    .map((n) => String(n.props.testID).replace("notice-row-", ""));

describe("[T082, FR-015] a pinned row shows once, whatever page the server puts it on", () => {
  it("a later page that still holds a pinned id adds no second row for it", async () => {
    const U1 = cancelled(1, { createdAt: at("15:00") });
    const N1 = plain(3, at("18:00"));
    const N2 = plain(4, at("17:00"));
    const api = newApi({ me: aliceMe, notices: [] }) as unknown as {
      handle: (input: unknown, init?: { method?: string }) => Promise<unknown>;
    };
    const inner = api.handle.bind(api);
    const page = (body: unknown) => ({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    api.handle = async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname !== "/v1/notices" || (init?.method ?? "GET") !== "GET")
        return inner(input, init);
      return url.searchParams.has("cursor")
        ? page({ items: [{ ...U1, urgent: true }, N2], nextCursor: null })
        : page({ items: [N1], nextCursor: "c1", pinned: [{ ...U1, urgent: true }] });
    };
    const r = await renderApp(<Activity />, { api: api as never });
    await press(r, "activity-more");
    expect(order(r)).toEqual([nid(1), nid(3), nid(4)]);
  });
});

describe("[US3-AS9, FR-015] pinned urgent rows come first", () => {
  const U1 = cancelled(1, { createdAt: at("15:00") });
  const U2 = cancelled(2, { createdAt: at("16:52") });
  const N1 = plain(3, at("18:00"));
  const READ = cancelled(4, { createdAt: at("14:00"), readAt: at("14:30") });

  it("the unread urgent rows, newest first, then the rest by time; a read urgent row is not pinned", async () => {
    const { r } = await open([N1, U2, U1, READ]);
    expect(order(r)).toEqual([nid(2), nid(1), nid(3), nid(4)]);
    expect(r.queryByTestId("activity-pinned")).not.toBeNull();
  });

  it("the pinned section has no heading of its own: nothing but rows inside it", async () => {
    const { r } = await open([N1, U2, U1]);
    const pinned = r.byTestId("activity-pinned");
    expect(headersIn(pinned)).toBe(0);
    expect(testIdsIn(pinned).filter((id) => /^notice-row-/.test(id))).toEqual([
      `notice-row-${nid(2)}`,
      `notice-row-${nid(1)}`,
    ]);
  });

  it("with nothing urgent there is no pinned section, and the rows are as they were; with one, the section is there", async () => {
    const some = await open([N1, U1]);
    expect(some.r.queryByTestId("activity-pinned")).not.toBeNull();
    const none = await open([N1, plain(5, at("17:00"))]);
    expect(none.r.queryByTestId("activity-pinned")).toBeNull();
    expect(order(none.r)).toEqual([nid(3), nid(5)]);
  });
});

describe("[US3-AS9, FR-015, XI] the 'Urgent' label", () => {
  it("is visible on an urgent row and absent on a plain one", async () => {
    const { r } = await open([cancelled(1), plain(3, at("18:00"))]);
    expect(textOf(r.byTestId(`notice-urgent-${nid(1)}`))).toBe("Urgent");
    expect(r.queryByTestId(`notice-urgent-${nid(3)}`)).toBeNull();
  });

  it("is in the accessibility label: 'Urgent. Unread. <sentence>, <time>'", async () => {
    const { r } = await open([cancelled(1)]);
    const label = labelOf(r.byTestId(`notice-row-${nid(1)}`));
    expect(label.startsWith("Urgent. Unread. ")).toBe(true);
    expect(label).toContain(
      "Boerne Youth Chargers cancelled 3rd–4th Navy's practice on Tue, Sep 7 (6:00 PM): lightning.",
    );
  });

  it("a plain unread row says 'Unread.' and not 'Urgent'", async () => {
    const { r } = await open([cancelled(1), plain(3, at("18:00"))]);
    expect(spoken(r.byTestId(`notice-row-${nid(3)}`))).toMatch(/Unread/);
    expect(spoken(r.byTestId(`notice-row-${nid(3)}`))).not.toMatch(/Urgent/);
  });
});

describe("[US5-AS4, FR-016] the guardian's subtitle", () => {
  it("'Leo · <time>' for one child, 'Leo and Mia · <time>' for two", async () => {
    const one = cancelled(1, { createdAt: at("16:52") });
    const two = cancelled(2, {
      createdAt: at("16:00"),
      params: {
        orgName: ORG,
        teamName: "3rd–4th Navy",
        eventKind: "practice",
        eventDate: "2027-09-07",
        startTime: "18:00",
        cancelReason: "lightning",
        childFirstNames: ["Leo", "Mia"],
      },
    });
    const { r } = await open([one, two]);
    expect(textOf(r.byTestId(`notice-subtitle-${nid(1)}`))).toBe(`Leo · ${clock(at("16:52"))}`);
    expect(textOf(r.byTestId(`notice-subtitle-${nid(2)}`))).toBe(
      `Leo and Mia · ${clock(at("16:00"))}`,
    );
  });

  it("a staff notice (no childFirstNames) has no such subtitle", async () => {
    const staff = notice({
      id: nid(6),
      kind: "staff_schedule_event_cancelled",
      audience: "subject",
      childId: null,
      createdAt: at("16:52"),
      params: {
        orgName: ORG,
        teamName: "3rd–4th Navy",
        eventKind: "practice",
        eventDate: "2027-09-07",
        startTime: "18:00",
        cancelReason: "weather",
        actorName: "Luis Ortega",
        actorRoleLabel: "Coach",
      },
      target: { type: "team_event", teamId: TEAM, eventId: EV(1) },
      urgent: true,
    } as never);
    const { r } = await open([cancelled(1), staff]);
    expect(r.queryByTestId(`notice-subtitle-${nid(1)}`)).not.toBeNull();
    expect(r.queryByTestId(`notice-subtitle-${nid(6)}`)).toBeNull();
    expect(textOf(r.byTestId(`notice-row-${nid(6)}`))).toContain("Coach Luis Ortega cancelled");
  });
});

describe("[US3-AS9] opening an urgent notice", () => {
  it("reads it; on the next load the row moves to its place by time and is still marked 'Urgent'", async () => {
    const U1 = cancelled(1, { createdAt: at("15:00") });
    const U2 = cancelled(2, { createdAt: at("16:52") });
    const N1 = plain(3, at("18:00"));
    const { r, api } = await open([N1, U2, U1]);
    expect(order(r)).toEqual([nid(2), nid(1), nid(3)]);
    await press(r, `notice-row-${nid(2)}`);
    expect(api.callsTo("POST", `/v1/notices/${nid(2)}/read`)).toHaveLength(1);
    await r.nav.refocus();
    await r.settle();
    expect(order(r)).toEqual([nid(1), nid(3), nid(2)]);
    expect(textOf(r.byTestId(`notice-urgent-${nid(2)}`))).toBe("Urgent");
    expect(labelOf(r.byTestId(`notice-row-${nid(2)}`))).not.toMatch(/Unread/);
  });

  it("the last pinned row read: the pinned section is gone", async () => {
    const { r } = await open([cancelled(1), plain(3, at("18:00"))]);
    expect(r.queryByTestId("activity-pinned")).not.toBeNull();
    await press(r, `notice-row-${nid(1)}`);
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId("activity-pinned")).toBeNull();
    expect(order(r)).toEqual([nid(3), nid(1)]);
  });
});

describe("[US3-AS9, US4-AS5, US5-AS4, US5-AS5] the four targets", () => {
  const CASES: [string, Record<string, unknown>, string, string][] = [
    [
      "team_event",
      { type: "team_event", teamId: TEAM, eventId: EV(1) },
      `/(tabs)/admin/teams/${TEAM}/events/${EV(1)}`,
      "staff_schedule_event_changed",
    ],
    [
      "team_schedule",
      { type: "team_schedule", teamId: TEAM },
      `/(tabs)/admin/teams/${TEAM}/schedule`,
      "staff_schedule_event_added",
    ],
    [
      "child_event",
      { type: "child_event", childId: CHILD, teamId: TEAM, eventId: EV(1) },
      `/(tabs)/kids/${CHILD}/teams/${TEAM}/events/${EV(1)}`,
      "schedule_event_cancelled",
    ],
    [
      "child_schedule",
      { type: "child_schedule", childId: CHILD, teamId: TEAM },
      `/(tabs)/kids/${CHILD}/teams/${TEAM}/schedule`,
      "schedule_event_added",
    ],
  ];
  it.each(CASES)(
    "%s opens %s, marks the notice read, and marks the team so Back returns to Activity",
    async (_t, target, href, kind) => {
      const n = cancelled(1, {
        kind,
        target,
        urgent: false,
        audience: kind.startsWith("staff") ? "subject" : "guardian",
      });
      const { r, api } = await open([n]);
      await press(r, `notice-row-${nid(1)}`);
      expect(r.router.lastHref()).toBe(href);
      expect(api.callsTo("POST", `/v1/notices/${nid(1)}/read`)).toHaveLength(1);
      expect(consumeOrigin(TEAM)).toBe("activity");
    },
  );

  it("a notice whose target is none (the event is gone) opens only the notice", async () => {
    const n = cancelled(1, { target: { type: "none" }, urgent: false });
    const { r } = await open([n]);
    await press(r, `notice-row-${nid(1)}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/home/activity/${nid(1)}`);
    expect(consumeOrigin(TEAM)).toBeNull();
  });
});

describe("[XI] accessibility of the urgent rows", () => {
  it("the rows reach 44 pt", async () => {
    const { r } = await open([cancelled(1), plain(3, at("18:00"))]);
    expectTapTargets(r, /^notice-row-/);
  });
  itIsAccessibleLargest("[XI]", "Activity with a pinned urgent row", async () => {
    const { r } = await open([cancelled(1), plain(3, at("18:00"))]);
    expect(r.queryByTestId("activity-pinned")).not.toBeNull();
    return r;
  });
});
