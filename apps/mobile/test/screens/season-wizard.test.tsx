/**
 * T012 [US1] [US2] New season wizard (`@/app/(tabs)/admin/[orgId]/seasons/new`, params `{ orgId }`).
 * US1-2/3 (start empty), US1-6 (end before start), US2-1..4 (copy, preselect, "You'll get"), FR-001/002, FR-016-style retry
 * (same id on every retry), SI-3 (Copy preselected), navigation table (step-1 focus on the name field with the keyboard;
 * step 2 focus on the heading; Back keeps entries; Cancel asks "Discard this season?" only when typed; Admin tab tap
 * leaves without asking), Edge: name_taken returns to step 1, source deleted meanwhile.
 * T052 [US4] copy team names: FR-008, SI-6 (season-new-copy-teams).
 * Ids (Appendix A): season-new-{step,name,sport-<s>,start,end,asof,next,cancel,step2-heading,start-empty,copy,copy-choose,
 * copy-source,preview,preview-row,create,error}, <date id>-{sheet,done,cancel}, discard-{dialog,confirm,cancel}, banner-retry.
 */
import { describe, expect, it } from "@jest/globals";
import { renderHook, userEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import Wizard from "@/app/(tabs)/admin/[orgId]/seasons/new";
import { adminApi } from "@/features/admin/adminApi";
import { useChosen } from "@/features/adminMode/choice";
import { markLeavingViaTab } from "@/features/common/leaveViaTab";
import { allText, fill, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  archivedTeam,
  controls,
  DID,
  division,
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  FALL27_ORDER,
  fullWorld,
  NO_LONGER_ADMIN,
  ORG1,
  pickDate,
  removeMeFromOrg,
  rowText,
  SEASONS,
  SID,
  season,
  seasonsPath,
  seasonsWorld,
  TID,
  teamsOf,
} from "../seasons-support";

type R = Awaited<ReturnType<typeof open>>;
const open = (api = newApi(fullWorld()), extra: Record<string, unknown> = {}) =>
  renderApp(<Wizard />, { api, params: { orgId: ORG1 }, ...extra });

const NEW = {
  name: "Fall 2028 Flag", // not used by any seed season (Fall 2028 exists, so the names differ)
  sport: "flag_football",
  start: "2028-08-01",
  end: "2028-11-12",
  asof: "2028-09-01",
};
async function step1(r: R, over: Partial<typeof NEW> = {}) {
  const v = { ...NEW, ...over };
  if (v.name) await fill(r, "season-new-name", v.name);
  if (v.sport) await press(r, `season-new-sport-${v.sport}`);
  if (v.start) await pickDate(r, "season-new-start", v.start);
  if (v.end) await pickDate(r, "season-new-end", v.end);
  if (v.asof) await pickDate(r, "season-new-asof", v.asof);
}
const toStep2 = async (r: R, over: Partial<typeof NEW> = {}) => {
  await step1(r, over);
  await press(r, "season-new-next");
};
const createBodies = (r: R) =>
  r.api.callsTo("POST", seasonsPath()).map((c) => c.body as Record<string, unknown>);
const label = (r: R, id: string) => String(r.byTestId(id).props.accessibilityLabel);

describe("[FR-001] step 1: details", () => {
  it("focuses the season name field and raises the keyboard; shows the title and 'Step 1 of 2'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("season-new-name");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(textOf(r.byTestId("season-new-step"))).toContain("Step 1 of 2");
    expect(allText(r)).toContain("New season");
  });

  it("offers the three sports by label and three date fields (unset: 'not set')", async () => {
    const r = await open();
    for (const [id, name] of [
      ["season-new-sport-tackle_football", "Tackle football"],
      ["season-new-sport-flag_football", "Flag football"],
      ["season-new-sport-cheer", "Cheer"],
    ] as const) {
      expect(String(r.byTestId(id).props.accessibilityLabel ?? textOf(r.byTestId(id)))).toContain(
        name,
      );
    }
    expect(label(r, "season-new-start")).toBe("Start date, not set");
    expect(label(r, "season-new-end")).toBe("End date, not set");
    expect(label(r, "season-new-asof")).toBe("Grades and ages as of, not set");
  });

  it("picked dates show in the fields", async () => {
    const r = await open();
    await pickDate(r, "season-new-start", NEW.start);
    expect(label(r, "season-new-start")).toBe("Start date, August 1, 2028");
  });

  it("[US1-6] Next with nothing filled shows each field's message and stays on step 1", async () => {
    const r = await open();
    await press(r, "season-new-next");
    expect(textOf(r.byTestId("season-new-name-error"))).toBe("Enter a season name.");
    expect(allText(r)).toContain("Choose a sport.");
    expect(textOf(r.byTestId("season-new-start-error"))).toBe("Choose a start date.");
    expect(textOf(r.byTestId("season-new-end-error"))).toBe("Choose an end date.");
    expect(textOf(r.byTestId("season-new-asof-error"))).toBe(
      "Choose the date grades and ages count from.",
    );
    expect(textOf(r.byTestId("season-new-step"))).toContain("Step 1 of 2");
    expect(r.api.callsTo("GET", `${seasonsPath()}/copy-sources`)).toHaveLength(0);
  });

  it("[US1-6] an end date before the start date is refused at the end field", async () => {
    const r = await open();
    await step1(r, { start: "2028-08-01", end: "2028-07-01" });
    await press(r, "season-new-next");
    expect(textOf(r.byTestId("season-new-end-error"))).toBe(
      "The end date can't be before the start date.",
    );
    expect(textOf(r.byTestId("season-new-step"))).toContain("Step 1 of 2");
  });

  it("[SI-5] the calendar offers only 2000-2099 (bounds passed to the picker)", async () => {
    const r = await open();
    await press(r, "season-new-start");
    const p = r.byTestId("season-new-start-picker").props;
    expect((p.minimumDate as Date).toISOString().slice(0, 10)).toBe("2000-01-01");
    expect((p.maximumDate as Date).toISOString().slice(0, 10)).toBe("2099-12-31");
  });
});

describe("[US1-2] [US1-3] step 2 with no source season: Start empty", () => {
  const emptyOrg = () => newApi(seasonsWorld());

  it("shows the step heading with the season name, takes focus, and says copying isn't possible yet", async () => {
    const r = await open(emptyOrg());
    await toStep2(r);
    expect(textOf(r.byTestId("season-new-step"))).toContain("Step 2 of 2");
    expect(textOf(r.byTestId("season-new-step2-heading"))).toBe("Divisions for Fall 2028 Flag");
    expect(r.focus.testID()).toBe("season-new-step2-heading");
    expect(allText(r)).toContain("You can copy divisions once a season has some.");
    expect(r.queryByTestId("season-new-copy")).toBeNull();
    expect(r.byTestId("season-new-start-empty").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(r.api.callsTo("GET", `${seasonsPath()}/copy-sources`)).toHaveLength(1);
  });

  it("Create season posts the details with a client id and no copy source, then opens the new season's page", async () => {
    const r = await open(emptyOrg());
    await toStep2(r);
    await press(r, "season-new-create");
    const [body] = createBodies(r);
    expect(body).toMatchObject({
      name: "Fall 2028 Flag",
      sport: "flag_football",
      startDate: "2028-08-01",
      endDate: "2028-11-12",
      ageAsOf: "2028-09-01",
      copyFromSeasonId: null,
    });
    expect(body?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/${body?.id}`);
    expect(r.router.calls.at(-1)?.method).toBe("replace");
    // 038 A5: admin mode then shows the season just made.
    const chosen = await renderHook(() => useChosen());
    expect(chosen.result.current).toEqual({ orgId: ORG1, seasonId: body?.id });
    expect(r.queryClient.getQueryData(queryKeys.season(ORG1, body?.id as string))).toBeTruthy();
  });

  it("[US1-3] the saved wizard leaves without a discard dialog", async () => {
    const r = await open(emptyOrg());
    await toStep2(r);
    await press(r, "season-new-create");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
  });
});

describe("[US2-1] [SI-3] step 2 with source seasons: Copy is preselected", () => {
  // Sources: seasons with >= 1 division, archived included: Fall 2027 (started Aug 3), Spring 2027 Flag, Fall 2026 (archived),
  // Fall 2025 (archived). Empty ones (Fall 2027 Cheer, Fall 2028) are not offered. Preselected: the latest start <= today
  // (2027-08-10) = Fall 2027. The obvious wrong rule, "latest start overall", would pick the empty Fall 2028.
  it("preselects the most recently started source and previews its divisions in FR-008 order", async () => {
    const r = await open();
    await toStep2(r);
    expect(r.byTestId("season-new-copy").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(rowText(r.byTestId("season-new-copy") as never)).toMatch(
      /Copy Fall 2027['’]s divisions/,
    );
    expect(allText(r)).toContain("You'll get");
    const rows = r.view.getAllByTestId("season-new-preview-row");
    expect(rows).toHaveLength(5);
    FALL27_ORDER.forEach((d, i) => {
      const t = rowText(rows[i] as never);
      expect(t).toContain(d.name);
      // A copy takes the new season's "as of" date (US2-2), so age rows read the wizard's date, not Fall 2027's.
      expect(t).toContain(d.summary.replace("as of Sep 1, 2027", "as of Sep 1, 2028"));
    });
  });

  it("'Choose another season' lists every source (archived marked), never empty seasons or another org's", async () => {
    const r = await open();
    await toStep2(r);
    await press(r, "season-new-copy-choose");
    const sources = r.view.getAllByTestId("season-new-copy-source").map((n) => rowText(n as never));
    expect(sources).toHaveLength(4);
    const has = (name: string) => sources.find((s) => s.includes(name));
    expect(has("Fall 2027")).toBeTruthy();
    expect(has("Spring 2027 Flag")).toBeTruthy();
    expect(has("Fall 2026")).toMatch(/Archived/);
    expect(has("Fall 2025")).toMatch(/Archived/);
    expect(has("Fall 2027")).not.toMatch(/Archived/);
    expect(allText(r)).not.toContain("Fall 2028 |"); // empty season is not a source
    expect(allText(r)).not.toContain("Colts");
  });

  it("choosing another source changes the label and the preview", async () => {
    const r = await open();
    await toStep2(r);
    await press(r, "season-new-copy-choose");
    const archived = r.view
      .getAllByTestId("season-new-copy-source")
      .find((n) => /Fall 2026/.test(rowText(n as never)));
    await userEvent.press(archived as never);
    await r.settle();
    expect(rowText(r.byTestId("season-new-copy") as never)).toMatch(
      /Copy Fall 2026['’]s divisions/,
    );
    expect(r.view.getAllByTestId("season-new-preview-row")).toHaveLength(2);
  });

  it("[US2-2] Create season copies: the request names the source, the page gets its divisions and the new 'as of'", async () => {
    const r = await open();
    await toStep2(r);
    await press(r, "season-new-create");
    const [body] = createBodies(r);
    expect(body?.copyFromSeasonId).toBe(SID.fall27);
    const created = r.queryClient.getQueryData(queryKeys.season(ORG1, body?.id as string)) as {
      divisions: unknown[];
      ageAsOf: string;
      name: string;
    };
    expect(created.divisions).toHaveLength(5);
    expect(created.ageAsOf).toBe("2028-09-01");
    expect(created.name).toBe("Fall 2028 Flag");
  });

  it("[US1-2] Start empty drops the preview and creates with no source", async () => {
    const r = await open();
    await toStep2(r);
    await press(r, "season-new-start-empty");
    expect(r.queryByTestId("season-new-preview")).toBeNull();
    expect(r.byTestId("season-new-start-empty").props.accessibilityState).toMatchObject({
      selected: true,
    });
    await press(r, "season-new-create");
    expect(createBodies(r)[0]?.copyFromSeasonId).toBeNull();
    const id = createBodies(r)[0]?.id as string;
    expect(
      (r.queryClient.getQueryData(queryKeys.season(ORG1, id)) as { divisions: unknown[] })
        .divisions,
    ).toHaveLength(0);
  });

  it("[SC-003] an org with only another org's divisions offers no copy", async () => {
    // Org 1 has no seasons; org 2 has a season with divisions that must not be offered.
    const r = await open(newApi(seasonsWorld({ org2: [SEASONS.coltsFall27()] })));
    await toStep2(r);
    expect(r.queryByTestId("season-new-copy")).toBeNull();
    expect(allText(r)).not.toContain("Colts");
  });
});

/** Fall 2027 with 3 + 2 active teams (and 1 archived) in two divisions, an archived Fall 2026 with 1, Spring 2027 with none. */
const teamsWorld = () =>
  seasonsWorld({
    org1: [
      season({
        id: SID.fall27,
        name: "Fall 2027",
        divisions: [
          division({ id: DID(1), name: "3rd–4th", teams: teamsOf(3, 1000) }),
          division({
            id: DID(2),
            name: "K–2nd",
            rangeFrom: 0,
            rangeTo: 2,
            teams: [...teamsOf(2, 1100), archivedTeam({ id: TID(1200), name: "Zeta" })],
          }),
        ],
      }),
      season({
        id: SID.spring27,
        name: "Spring 2027 Flag",
        sport: "flag_football",
        startDate: "2027-02-01",
        endDate: "2027-05-15",
        divisions: [division({ id: DID(20), name: "1st–2nd", rangeFrom: 1, rangeTo: 2 })],
      }),
      season({
        id: SID.fall26,
        name: "Fall 2026",
        startDate: "2026-08-04",
        endDate: "2026-11-15",
        archived: { at: "2026-11-20T12:00:00.000Z", by: null },
        divisions: [division({ id: DID(30), name: "3rd–4th", teams: teamsOf(1, 1300) })],
      }),
    ],
  });
const checkbox = (r: R) => r.queryByTestId("season-new-copy-teams");
const pickSource = async (r: R, name: RegExp) => {
  await press(r, "season-new-copy-choose");
  const n = r.view
    .getAllByTestId("season-new-copy-source")
    .find((x) => name.test(rowText(x as never)));
  await userEvent.press(n as never);
  await r.settle();
};

describe("[US4] [FR-008] also copy team names", () => {
  it("shows for a source with active teams: ticked, labelled with its count, with the hint", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    const box = r.byTestId("season-new-copy-teams");
    expect(box.props.accessibilityLabel).toBe("Also copy team names (5 teams)");
    expect(box.props.accessibilityHint).toBe("Names only. Archived teams aren't copied.");
    expect(box.props.accessibilityState).toMatchObject({ checked: true });
  });

  it("is hidden for Start empty and for a source with no active teams", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    await press(r, "season-new-start-empty");
    expect(checkbox(r)).toBeNull();
    await press(r, "season-new-copy");
    expect(checkbox(r)).not.toBeNull();
    await pickSource(r, /Spring 2027/);
    expect(checkbox(r)).toBeNull();
    const none = await open(newApi(fullWorld()));
    await toStep2(none);
    expect(checkbox(none)).toBeNull();
  });

  it("uses '1 team' for a source with one", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    await pickSource(r, /Fall 2026/);
    expect(r.byTestId("season-new-copy-teams").props.accessibilityLabel).toBe(
      "Also copy team names (1 team)",
    );
  });

  it("the 'You'll get' rows show each division's team count while ticked, not when unticked", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    const rows = () =>
      r.view.getAllByTestId("season-new-preview-row").map((x) => rowText(x as never));
    expect(rows()[0]).toContain("K–2nd");
    expect(rows()[0]).toContain("2 teams");
    expect(rows()[1]).toContain("3 teams");
    await press(r, "season-new-copy-teams");
    expect(rows().join("")).not.toMatch(/teams?\b/);
  });

  it("ticked: Create sends copyTeams true and the new season has the active teams", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    await press(r, "season-new-create");
    const [body] = createBodies(r);
    expect(body?.copyTeams).toBe(true);
    const created = r.queryClient.getQueryData(queryKeys.season(ORG1, body?.id as string)) as {
      teamCount: number;
    };
    expect(created.teamCount).toBe(5);
  });

  it("unticked: Create sends copyTeams false", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    await press(r, "season-new-copy-teams");
    expect(r.byTestId("season-new-copy-teams").props.accessibilityState).toMatchObject({
      checked: false,
    });
    await press(r, "season-new-create");
    expect(createBodies(r)[0]?.copyTeams).toBe(false);
  });

  it("[SI-6] the choice is kept when another source is picked", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    await press(r, "season-new-copy-teams"); // unticked
    await pickSource(r, /Fall 2026/);
    expect(r.byTestId("season-new-copy-teams").props.accessibilityState).toMatchObject({
      checked: false,
    });
    await press(r, "season-new-copy-teams"); // ticked
    await pickSource(r, /Fall 2027/);
    expect(r.byTestId("season-new-copy-teams").props.accessibilityState).toMatchObject({
      checked: true,
    });
  });

  it("[SI-6] a ticked choice is sent false when the chosen source has no teams or Start empty is chosen", async () => {
    const r = await open(newApi(teamsWorld()));
    await toStep2(r);
    await pickSource(r, /Spring 2027/);
    await press(r, "season-new-create");
    expect(createBodies(r)[0]?.copyTeams).toBe(false);
    const e = await open(newApi(teamsWorld()));
    await toStep2(e);
    await press(e, "season-new-start-empty");
    await press(e, "season-new-create");
    expect(createBodies(e)[0]?.copyTeams).toBe(false);
  });

  it("an org with no source sends copyTeams false", async () => {
    const r = await open(newApi(seasonsWorld()));
    await toStep2(r);
    await press(r, "season-new-create");
    expect(createBodies(r)[0]?.copyTeams).toBe(false);
  });

  it("the retry after a lost answer sends the same id and copyTeams", async () => {
    const api = newApi(teamsWorld());
    const r = await open(api);
    await toStep2(r);
    await press(r, "season-new-copy-teams"); // unticked
    controls(api).commitThenDropResponse("create");
    await press(r, "season-new-create");
    await press(r, "banner-retry");
    const bodies = createBodies(r);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]?.id).toBe(bodies[0]?.id);
    expect(bodies.map((b) => b.copyTeams)).toEqual([false, false]);
  });
});

itIsAccessibleLargest(
  "[SC-005] [Constitution XI]",
  "wizard step 2 with the copy-teams checkbox",
  async (v) => {
    const r = await open(newApi(teamsWorld()), v);
    await toStep2(r);
    return r;
  },
);

describe("[Edge] retry after a lost answer sends the same id", () => {
  it("the create commits, the client sees a network error, Retry sends the same id and opens the season", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await toStep2(r);
    controls(api).commitThenDropResponse("create");
    await press(r, "season-new-create");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    expect(r.router.lastHref()).toBeNull();
    await press(r, "banner-retry");
    const bodies = createBodies(r);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]?.id).toBe(bodies[0]?.id);
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${ORG1}/seasons/${bodies[0]?.id}`);
  });

  it("an offline Create keeps the entries and the same id on the next attempt", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await toStep2(r);
    api.setOffline(true);
    await press(r, "season-new-create");
    api.setOffline(false);
    await press(r, "banner-retry");
    const bodies = createBodies(r);
    expect(bodies.length).toBeGreaterThanOrEqual(1);
    expect(new Set(bodies.map((b) => b.id)).size).toBe(1);
    expect(r.router.lastHref()).toMatch(new RegExp(`/seasons/${bodies[0]?.id}$`));
  });
});

describe("[Edge] name_taken and a deleted source", () => {
  it("a taken name (case-insensitive, archived included) returns to step 1 with the message at the name field", async () => {
    const r = await open();
    await toStep2(r, { name: "fall 2026" }); // Fall 2026 is archived: still taken
    await press(r, "season-new-create");
    expect(textOf(r.byTestId("season-new-step"))).toContain("Step 1 of 2");
    expect(textOf(r.byTestId("season-new-name-error"))).toBe(
      "Another season in this organization is called fall 2026.",
    );
    expect(r.focus.testID()).toBe("season-new-name");
    expect(r.router.lastHref()).toBeNull();
  });

  it("the same name in another org is fine (Colts have 'Colts Fall 2027'; org 1 can use 'Colts Fall 2027')", async () => {
    const r = await open();
    await toStep2(r, { name: "Colts Fall 2027" });
    await press(r, "season-new-create");
    expect(r.router.lastHref()).toMatch(new RegExp(`/seasons/${createBodies(r)[0]?.id}$`));
  });

  it("a source deleted meanwhile: 'That season was deleted. Choose again.', the list refreshes, nothing created", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await toStep2(r);
    controls(api).removeAsOtherAdmin(SID.fall27);
    await press(r, "season-new-create");
    expect(allText(r)).toContain("That season was deleted. Choose again.");
    expect(r.router.lastHref()).toBeNull();
    // refreshed sources: the latest started one left is Spring 2027 Flag
    expect(rowText(r.byTestId("season-new-copy") as never)).toMatch(
      /Copy Spring 2027 Flag['’]s divisions/,
    );
  });
});

describe("[nav] Back, Cancel and the Admin tab", () => {
  it("Back from step 2 returns to step 1 with the entries kept, and does not leave the screen", async () => {
    const r = await open();
    await toStep2(r);
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(textOf(r.byTestId("season-new-step"))).toContain("Step 1 of 2");
    expect(r.byTestId("season-new-name").props.value).toBe("Fall 2028 Flag");
    expect(label(r, "season-new-start")).toBe("Start date, August 1, 2028");
    expect(label(r, "season-new-end")).toBe("End date, November 12, 2028");
    expect(label(r, "season-new-asof")).toBe("Grades and ages as of, September 1, 2028");
    expect(r.byTestId("season-new-sport-flag_football").props.accessibilityState).toMatchObject({
      selected: true,
    });
  });

  it("Cancel on step 1 goes back; with nothing typed no dialog asks", async () => {
    const r = await open();
    await press(r, "season-new-cancel");
    expect(r.router.wentBack()).toBe(true);
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });

  it("after typing, leaving asks 'Discard this season?'; Keep editing stays, Discard leaves", async () => {
    const r = await open();
    await fill(r, "season-new-name", "Fa");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Discard this season?");
    expect(allText(r)).toMatch(/What you entered hasn.t been saved\./);
    await press(r, "discard-cancel");
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("the Admin tab tap with typed input discards without asking (step 1)", async () => {
    const r = await open();
    await fill(r, "season-new-name", "Fall 2028");
    await expectLeavesViaAdminTab(r);
  });
});

describe("[T084] copy sources fail to load", () => {
  it("shows only the error with Retry: no 'copy once a season has some' text, no Create season", async () => {
    const api = newApi(fullWorld());
    // the query retries a server error once, so it fails twice before Retry
    api.fail("GET", `${seasonsPath()}/copy-sources`, { status: 500, code: "internal" }, 2);
    const r = await open(api);
    await toStep2(r);
    expect(r.queryByTestId("banner-retry")).not.toBeNull();
    expect(allText(r)).not.toContain("You can copy divisions once a season has some.");
    expect(r.queryByTestId("season-new-start-empty")).toBeNull();
    expect(r.byTestId("season-new-create").props.accessibilityState).toMatchObject({
      disabled: true,
    });
    await press(r, "season-new-create");
    expect(createBodies(r)).toHaveLength(0);
    await press(r, "banner-retry");
    expect(r.queryByTestId("season-new-start-empty")).not.toBeNull();
    expect(r.queryByTestId("banner")).toBeNull();
  });
});

describe("[PE-3] one discard guard", () => {
  it("a tab-tap mark left by an earlier screen does not skip this wizard's dialog", async () => {
    markLeavingViaTab();
    const r = await open();
    await fill(r, "season-new-name", "Fa");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });
});

describe("[Audit] no longer an admin", () => {
  it("a 404 on creating says so and goes to Home", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await toStep2(r);
    await r.queryClient.prefetchQuery({
      queryKey: queryKeys.org(ORG1),
      queryFn: () => adminApi.org(ORG1),
    });
    removeMeFromOrg(api);
    await press(r, "season-new-create");
    expectNoLongerAdmin(r);
    expect(NO_LONGER_ADMIN).toContain("Chargers");
  });

  it("a 404 on the copy sources does the same", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await r.queryClient.prefetchQuery({
      queryKey: queryKeys.org(ORG1),
      queryFn: () => adminApi.org(ORG1),
    });
    removeMeFromOrg(api);
    await step1(r);
    await press(r, "season-new-next");
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-005] [Constitution XI]", "wizard step 1", (v) =>
  open(newApi(fullWorld()), v),
);
itIsAccessibleLargest("[SC-005] [Constitution XI]", "wizard step 2", async (v) => {
  const r = await open(newApi(fullWorld()), v);
  await toStep2(r);
  return r;
});
