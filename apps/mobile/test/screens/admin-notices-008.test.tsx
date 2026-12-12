/**
 * 008a (specs/008-league-layer T018; US2-AS1..AS3, FR-006): `org_league_changed` reads as the three sentences, with a full stop, in the
 * Activity tab and the notice detail; the org's activity card shows the three activity sentences (no full stop, like every activity line).
 * The actor is written "Sports app team" exactly as the spec words the sentences (no leading "The", unlike 002's `noticeText` actor, which
 * reads "The Sports app team"). If the spec's wording is meant to follow that actor, change TEAM here in one place.
 * Tests-first: `org_league_changed` and `org.league_changed` are not in the contracts yet (T004), nor the sentences (T022, T023).
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import NoticeDetail from "@/app/(tabs)/home/activity/[noticeId]";
import Activity from "@/app/(tabs)/home/activity/index";
import { noticeSentence } from "@/features/notices/noticeText";
import { allText, newApi, press, textOf } from "../_support";
import { AID, adminNotice, adminWorld, chargers, orgActivityItem } from "../admin-fixtures";
import { aliceMe, notice } from "../fixtures";
import { renderApp } from "../render";

const TEAM = "The Sports app team";
const CTYFL = "Central Texas Youth Football League";
const HCYFL = "Hill Country Youth Football and Cheer";

const leagueNotice = (params: NoticeItem["params"], over: Partial<NoticeItem> = {}): NoticeItem =>
  adminNotice({
    kind: "org_league_changed",
    audience: "admin",
    params: { actorName: TEAM, actorKind: "operator", ...params },
    ...over,
  });

describe("[US2-AS1..AS3] the three notice sentences", () => {
  it("added: no old name", () => {
    expect(
      noticeSentence(leagueNotice({ orgName: "Wimberley Youth Football", newName: CTYFL })),
    ).toBe(`${TEAM} added Wimberley Youth Football to ${CTYFL}.`);
  });
  it("taken out: no new name", () => {
    expect(
      noticeSentence(leagueNotice({ orgName: "Kerrville Youth Football", oldName: HCYFL })),
    ).toBe(`${TEAM} took Kerrville Youth Football out of ${HCYFL}.`);
  });
  it("moved: both names", () => {
    expect(
      noticeSentence(
        leagueNotice({ orgName: "Round Rock Youth Football", oldName: CTYFL, newName: HCYFL }),
      ),
    ).toBe(`${TEAM} moved Round Rock Youth Football from ${CTYFL} to ${HCYFL}.`);
  });
  it("reads well with no params at all: a sentence, no placeholder", () => {
    const s = noticeSentence(leagueNotice({}));
    expect(s).not.toMatch(/undefined|null|\[object/);
    expect(s.endsWith(".")).toBe(true);
  });
  it("never shows a contact value or a code", () => {
    expect(noticeSentence(leagueNotice({ orgName: "A", oldName: "B", newName: "C" }))).not.toMatch(
      /@|\+\d{6,}|\d{6}/,
    );
  });
});

describe("[FR-027] the notice in the app", () => {
  const n = leagueNotice({ orgName: "Boerne Youth Chargers", oldName: CTYFL, newName: HCYFL });

  it("the Activity list row reads the sentence", async () => {
    const r = await renderApp(<Activity />, {
      api: newApi({ me: aliceMe, notices: [notice({ ...n })] }),
    });
    expect(allText(r)).toContain(`${TEAM} moved Boerne Youth Chargers from ${CTYFL} to ${HCYFL}.`);
  });

  it("the detail focuses the sentence and its target opens the org page (as for an org rename)", async () => {
    const r = await renderApp(<NoticeDetail />, {
      api: newApi({ me: aliceMe, notices: [n] }),
      params: { noticeId: n.id },
    });
    expect(r.focus.testID()).toBe("notice-sentence");
    expect(textOf(r.byTestId("notice-sentence"))).toBe(
      `${TEAM} moved Boerne Youth Chargers from ${CTYFL} to ${HCYFL}.`,
    );
    await press(r, "notice-open-org");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}`);
  });
});

describe("[US2-AS1..AS3, FR-006] the org's activity card", () => {
  const league = (before: string | null, after: string | null, id: string) =>
    orgActivityItem({
      id,
      at: "2026-12-04T09:00:00.000Z",
      actor: { kind: "operator" },
      action: "org.league_changed",
      subject: null,
      changes: [{ field: "league", before, after }],
    });
  const card = async (item: ReturnType<typeof league>) => {
    const r = await renderApp(<OrgPage />, {
      api: newApi(adminWorld([chargers({ activity: [item] })])),
      params: { orgId: AID.org1 },
    });
    return textOf(r.byTestId("org-activity-card"));
  };

  it("added", async () => {
    expect(await card(league(null, CTYFL, "4001"))).toContain(
      `${TEAM} added Boerne Youth Chargers to ${CTYFL}`,
    );
  });
  it("taken out", async () => {
    expect(await card(league(HCYFL, null, "4002"))).toContain(
      `${TEAM} took Boerne Youth Chargers out of ${HCYFL}`,
    );
  });
  it("moved", async () => {
    expect(await card(league(CTYFL, HCYFL, "4003"))).toContain(
      `${TEAM} moved Boerne Youth Chargers from ${CTYFL} to ${HCYFL}`,
    );
  });
  it("no placeholder on any of the three", async () => {
    for (const [b, a, id] of [
      [null, CTYFL, "4004"],
      [HCYFL, null, "4005"],
      [CTYFL, HCYFL, "4006"],
    ] as const) {
      expect(await card(league(b, a, id))).not.toMatch(/undefined|null|made a change/);
    }
  });
});
