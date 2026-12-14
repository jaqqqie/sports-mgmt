/**
 * [018 US1 AS-4, AS-5, AS-6; FR-004, FR-005, FR-013] Next up and the quick actions on the child page (`@/app/(tabs)/kids/[childId]/index`).
 * Replaces 011's `next-box.test.tsx` (the per-row Next box is gone, 018 D9). Its cases map here:
 *  - US5-AS1 "the next event: a practice / a game with its day and place"  -> "[AS-4] a practice ..." and "[AS-4] a game ..."
 *  - US5-AS2 "a cancelled next event, then the next open one"              -> "[AS-4] a cancelled next ... 'Then:'"
 *  - US5-AS3 "See schedule opens the child's team schedule"                -> child-seasons-team.test / "[FR-006] See schedule per row" here
 *  - US5-AS3 "nothing to come: 'Nothing on the schedule yet.'"             -> "[AS-5] teams with nothing to come: 'Nothing scheduled'"
 *  - US5-AS1 "matched by registrationId; a row with no team has none"       -> "[FR-006] See schedule per row with a team"
 *  - US5-AS1 "a 404 leaves the Seasons card as it was"                     -> "[Edge] a 404 on the schedules read"
 *  - XI "header, 44 pt, largest text"                                      -> "[FR-013]" cases
 * Wording (plan "Wording"): "Next up"; "Game · Sat, Sep 11 · 9:00 AM" / "Practice · Tue, Sep 7 · 6:00–7:30 PM"; "<team> · <event title>"; the place;
 * "Arrive 8:30 AM"; "Cancelled · <Reason>" and "Then: <next open event line>"; empty "Nothing scheduled" + SCHEDULE_EMPTY_BODY.
 * Ids: child-next-card, child-next-empty, child-next-then, child-quick-schedule, child-quick-chat, next-see-schedule.
 */
import { describe, expect, it } from "@jest/globals";
import { themeFor } from "@sm/theme";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import type { FakeApi } from "../_helpers";
import { allText, itIsAccessibleLargest, press, styleOf, textOf } from "../_support";
import { chatOn, roomRow } from "../fake-api/chat";
import { ORG_NAME, REG, registrationApi } from "../fake-api/registrations";
import { EV, ev, type GuardianItem, game, ID, schedulesOn } from "../fake-api/schedules";
import { aliceMe, c1AsAlice, ID as FID } from "../fixtures";
import { renderApp } from "../render";
import { expectTapTargets, findAll, KID, KID_TEAM, spoken } from "../schedules-support";

const person = { firstName: "Luis", lastName: "Ortega", isHead: true };
const season = (id: string, name: string, team: string | null) => ({
  id,
  seasonName: name,
  orgName: ORG_NAME,
  division: { name: "3rd–4th" },
  registeredBy: { name: "Priya Ortega", isMe: false },
  registeredAt: "2027-06-01T15:00:00.000Z",
  seasonStartDate: "2027-08-03",
  can: { withdraw: true },
  fee: null,
  team: team
    ? { name: team, staffGroups: [{ label: "Coach", pluralLabel: "Coaches", people: [person] }] }
    : null,
});
const item = (over: Partial<GuardianItem> = {}): GuardianItem => ({
  registrationId: REG.regLeo,
  team: { id: ID.navy, name: "3rd–4th Navy" },
  next: ev(1, { date: "2027-09-07" }),
  nextOpen: null,
  hasPast: true,
  ...over,
});
const gold = (over: Partial<GuardianItem> = {}): GuardianItem =>
  item({
    registrationId: REG.regSofia,
    team: { id: ID.gold, name: "3rd–4th Gold" },
    next: game(22, { date: "2027-09-25", opponent: "Kerrville Kings" }),
    ...over,
  });

function world(
  items: GuardianItem[] | null,
  {
    rows = [season(REG.regLeo, "Fall 2027", "3rd–4th Navy")],
    rooms = [ID.navy],
  }: { rows?: unknown[]; rooms?: string[] | null } = {},
): FakeApi {
  const base = registrationApi(
    { me: aliceMe, children: [c1AsAlice()] as never, activity: { [FID.c1]: [] } },
    { childItems: { [FID.c1]: rows as never } },
  );
  const sch =
    items === null
      ? base
      : schedulesOn(base, { guardian: { childId: FID.c1, firstName: "Sam", items } });
  return rooms === null
    ? sch
    : chatOn(sch, {
        list: { active: rooms.map((teamId) => roomRow({ teamId })), archived: [] },
      });
}
const open = (api: FakeApi, extra = {}) =>
  renderApp(<ChildProfile />, { api, params: { childId: FID.c1 }, ...extra });

/** The colours of the text element(s) under `card` that say exactly `words` (a host `Text`, not its wrapper). */
const lineColour = (card: unknown, words: string): unknown[] =>
  findAll(card, (n) => textOf(n) === words && styleOf(n as never).color !== undefined).map(
    (n) => styleOf(n as never).color,
  );

describe("[023 US2 FR-003 FR-004] the emphasised card (plan D6)", () => {
  it("filled with `emphasis`; 'Next up' muted; the when line `onEmphasis` with only the time in `emphasisTime`", async () => {
    for (const scheme of ["light", "dark"] as const) {
      const t = themeFor(scheme);
      const r = await open(world([item()]), { scheme }); // Practice · Tue, Sep 7 · 6:00–7:30 PM
      const card = r.byTestId("child-next-card");
      expect(
        findAll(card, (n) => styleOf(n as never).backgroundColor === t.color.emphasis),
      ).not.toHaveLength(0);
      expect(lineColour(card, "Next up")).toEqual([t.color.onEmphasisMuted]);
      expect(lineColour(card, "Practice · Tue, Sep 7 · 6:00–7:30 PM")).toEqual([
        t.color.onEmphasis,
      ]);
      expect(lineColour(card, "6:00–7:30 PM")).toEqual([t.color.emphasisTime]); // the nested time, nothing else
    }
  });

  it("a game: the time part is the start time alone", async () => {
    const t = themeFor("light");
    const r = await open(world([item({ next: game(3) })]));
    expect(lineColour(r.byTestId("child-next-card"), "9:00 AM")).toEqual([t.color.emphasisTime]);
  });

  it("a game with no opponent yet: '... vs TBD'", async () => {
    const r = await open(world([item({ next: game(3, { opponent: null }) })]));
    expect(textOf(r.byTestId("child-next-card"))).toContain("3rd–4th Navy vs TBD");
  });

  it("a cancelled card uses neither `emphasis` nor `emphasisTime`", async () => {
    const t = themeFor("light");
    const r = await open(
      world([item({ next: ev(2, { cancelled: { reason: "lightning", reasonText: null } }) })]),
    );
    const card = r.byTestId("child-next-card");
    expect(t.color.emphasis).toBeDefined(); // (an undefined role would match every node without a fill)
    expect(
      findAll(card, (n) => styleOf(n as never).backgroundColor === t.color.emphasis),
    ).toHaveLength(0);
    expect(
      findAll(card, (n) => styleOf(n as never).backgroundColor === t.color.surface),
    ).not.toHaveLength(0);
    expect(t.color.emphasisTime).toBeDefined();
    expect(findAll(card, (n) => styleOf(n as never).color === t.color.emphasisTime)).toHaveLength(
      0,
    );
  });
});

describe("[AS-4, FR-004] Next up: the soonest event over the child's teams", () => {
  it("a practice: 'Next up', 'Practice · Tue, Sep 7 · 6:00–7:30 PM', '3rd–4th Navy · Practice', the place", async () => {
    const r = await open(world([item()]));
    const card = r.byTestId("child-next-card");
    const text = textOf(card);
    expect(text).toContain("Next up");
    expect(text).toContain("Practice · Tue, Sep 7 · 6:00–7:30 PM");
    expect(lineColour(card, "3rd–4th Navy")).toHaveLength(1); // the team line, on its own line
    expect(text).not.toContain("3rd–4th Navy · Practice");
    expect(text).toContain("Boerne Community Park, Field 2");
    expect(r.queryByTestId("child-next-then")).toBeNull();
    expect(r.queryByTestId("child-next-empty")).toBeNull();
  });

  it("a game names the opponent, the day, the start and the arrive time", async () => {
    const r = await open(world([item({ next: game(3, { arriveTime: "08:30" }) })]));
    const text = textOf(r.byTestId("child-next-card"));
    expect(text).toContain("Game · Sat, Sep 11 · 9:00 AM");
    expect(text).toContain("3rd–4th Navy vs Helotes Hawks");
    expect(text).toContain("Boerne Champion HS Field");
    expect(text).toContain("Arrive 8:30 AM");
  });

  it("two teams: the sooner one is shown (Navy's Sep 7 practice, not Gold's Sep 25 game); swapped dates, Gold's", async () => {
    const rows = [
      season(REG.regLeo, "Fall 2027", "3rd–4th Navy"),
      season(REG.regSofia, "Fall 2027", "3rd–4th Gold"),
    ];
    const a = await open(world([item(), gold()], { rows }));
    expect(textOf(a.byTestId("child-next-card"))).toContain("3rd–4th Navy");
    const b = await open(world([item({ next: ev(1, { date: "2027-09-30" }) }), gold()], { rows }));
    expect(textOf(b.byTestId("child-next-card"))).toContain("Kerrville Kings");
    expect(textOf(b.byTestId("child-next-card"))).not.toContain("3rd–4th Navy");
  });

  it("is one button whose spoken label holds the whole card", async () => {
    const r = await open(world([item({ next: game(3, { arriveTime: "08:30" }) })]));
    const label = spoken(r.byTestId("child-next-card"));
    expect(label).toContain("Next up");
    expect(label).toContain("Game · Sat, Sep 11 · 9:00 AM");
    expect(label).toContain("Boerne Champion HS Field");
    expect(label).toContain("Arrive 8:30 AM");
  });

  it("a cancelled next: 'Cancelled · Lightning' and 'Then: <the next open one>'; a plain one has neither", async () => {
    const r = await open(
      world([
        item({
          next: ev(2, { date: "2027-09-09", cancelled: { reason: "lightning", reasonText: null } }),
          nextOpen: game(3),
        }),
      ]),
    );
    const text = textOf(r.byTestId("child-next-card"));
    expect(text).toContain("Thu, Sep 9");
    expect(text).toContain("Cancelled · Lightning");
    expect(textOf(r.byTestId("child-next-then"))).toBe(
      "Then: Game vs Helotes Hawks · Sat, Sep 11 · 9:00 AM",
    );
    expect(spoken(r.byTestId("child-next-card"))).toContain("Cancelled · Lightning");
    const plain = await open(world([item()]));
    expect(textOf(plain.byTestId("child-next-card"))).not.toContain("Cancelled");
  });

  it("a tap opens the event page in the Family stack", async () => {
    const r = await open(world([item()]));
    await press(r, "child-next-card");
    expect(r.router.lastHref()).toBe(`${KID_TEAM}/events/${EV(1)}`);
  });

  it("Back from the event page returns focus to the card", async () => {
    const r = await open(world([item()]));
    await press(r, "child-next-card");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("child-next-card");
  });
});

describe("[AS-5] nothing to come, no team", () => {
  it("teams with nothing to come: 'Nothing scheduled' and the schedule line, not a card; quick actions stay", async () => {
    const r = await open(world([item({ next: null, nextOpen: null, hasPast: false })]));
    expect(r.queryByTestId("child-next-card")).toBeNull();
    expect(textOf(r.byTestId("child-next-empty"))).toContain("Nothing scheduled");
    expect(allText(r)).toContain("Games and practices show up here once they're added.");
    expect(r.queryByTestId("child-quick-schedule")).not.toBeNull();
  });

  it("no team at all: neither the card nor the quick actions; with a team beside it, both", async () => {
    const none = await open(world([], { rows: [season(REG.regLeo, "Fall 2027", null)] }));
    expect(none.queryByTestId("child-next-card")).toBeNull();
    expect(none.queryByTestId("child-next-empty")).toBeNull();
    expect(none.queryByTestId("child-quick-schedule")).toBeNull();
    expect(none.queryByTestId("child-quick-chat")).toBeNull();
    const some = await open(world([item()]));
    expect(some.queryByTestId("child-next-card")).not.toBeNull();
    expect(some.queryByTestId("child-quick-schedule")).not.toBeNull();
  });

  it("[Edge] a 404 on the schedules read (nothing seeded) leaves the page as it was: no card, no error box, the Seasons rows still there", async () => {
    const r = await open(world(null));
    expect(r.queryByTestId("child-season-row")).not.toBeNull();
    expect(r.queryByTestId("child-next-card")).toBeNull();
    expect(r.queryByTestId("banner-retry")).toBeNull();
  });
});

describe("[AS-6, FR-005] quick actions for the card's team", () => {
  it("Schedule opens the team's schedule for the child; spoken 'Schedule, 3rd–4th Navy'", async () => {
    const r = await open(world([item()]));
    expect(spoken(r.byTestId("child-quick-schedule"))).toBe("Schedule, 3rd–4th Navy");
    await press(r, "child-quick-schedule");
    expect(r.router.lastHref()).toBe(`${KID_TEAM}/schedule`);
  });

  it("Team chat opens the team's room in the Family stack, when the adult is in it", async () => {
    const r = await open(world([item()]));
    expect(spoken(r.byTestId("child-quick-chat"))).toBe("Team chat, 3rd–4th Navy");
    await press(r, "child-quick-chat");
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/chat/${ID.navy}`);
  });

  it("no Team chat when the team's room is not among the adult's active rooms, or the rooms read fails; Schedule stays", async () => {
    const other = await open(world([item()], { rooms: [ID.gold] }));
    expect(other.queryByTestId("child-quick-chat")).toBeNull();
    expect(other.queryByTestId("child-quick-schedule")).not.toBeNull();
    const failed = await open(world([item()], { rooms: null }));
    expect(failed.queryByTestId("child-quick-chat")).toBeNull();
    const inRoom = await open(world([item()]));
    expect(inRoom.queryByTestId("child-quick-chat")).not.toBeNull();
  });

  it("follows the soonest event's team (Gold's when Gold plays first)", async () => {
    const rows = [
      season(REG.regLeo, "Fall 2027", "3rd–4th Navy"),
      season(REG.regSofia, "Fall 2027", "3rd–4th Gold"),
    ];
    const r = await open(
      world([item({ next: ev(1, { date: "2027-09-30" }) }), gold()], {
        rows,
        rooms: [ID.navy, ID.gold],
      }),
    );
    await press(r, "child-quick-chat");
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/chat/${ID.gold}`);
  });

  it("Back from Schedule or Team chat returns focus to the button that opened it", async () => {
    const r = await open(world([item()]));
    await press(r, "child-quick-schedule");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("child-quick-schedule");
    await press(r, "child-quick-chat");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("child-quick-chat");
  });

  it("no Roster button (FR-005: no guardian roster read)", async () => {
    const r = await open(world([item()]));
    expect(allText(r)).not.toMatch(/Roster/);
  });
});

describe("[FR-006] See schedule per Teams & seasons row with a team", () => {
  it("each row with a team (matched by registrationId) has See schedule opening that team's schedule; a row with no team has none", async () => {
    const r = await open(
      world([item(), gold()], {
        rows: [
          season(REG.regLeo, "Fall 2027", "3rd–4th Navy"),
          season(REG.regSofia, "Spring 2027", null),
        ],
      }),
    );
    const rows = r.view.getAllByTestId("child-season-row");
    expect(rows).toHaveLength(2);
    expect(r.view.getAllByTestId("next-see-schedule")).toHaveLength(1);
    expect(spoken(r.byTestId("next-see-schedule"))).toBe("See schedule, 3rd–4th Navy");
    await press(r, "next-see-schedule");
    expect(r.router.lastHref()).toBe(`${KID_TEAM}/schedule`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("next-see-schedule");
  });

  it("the page holds no Next box any more", async () => {
    const r = await open(world([item()]));
    for (const id of ["next-heading", "next-event", "next-open", "next-empty"])
      expect(r.queryByTestId(id)).toBeNull();
    expect(r.queryByTestId(`next-box-${REG.regLeo}`)).toBeNull();
    expect(KID).toContain(FID.c1);
  });
});

describe("[FR-013] accessibility", () => {
  it("the card, the quick actions and See schedule reach 44 pt", async () => {
    const r = await open(world([item()]));
    expectTapTargets(
      r,
      "child-next-card",
      "child-quick-schedule",
      "child-quick-chat",
      "next-see-schedule",
    );
  });
  itIsAccessibleLargest("[FR-013]", "the child page with Next up (cancelled, then)", (v) =>
    open(
      world([
        item({
          next: ev(2, { cancelled: { reason: "heat", reasonText: null } }),
          nextOpen: game(3),
        }),
      ]),
      v,
    ),
  );
  itIsAccessibleLargest("[FR-013]", "the child page with Next up", (v) =>
    open(world([item({ next: game(3, { arriveTime: "08:30" }) })]), v),
  );
});
