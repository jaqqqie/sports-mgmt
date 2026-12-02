/**
 * T012 [US1] [US2] [US3] Add / edit division
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/new` and `.../divisions/[divisionId]`).
 * US1-4/5/6 (add with grade or age range, validation), US3-2/3 (edit, remove), US3-6 / FR-014 (conflict), FR-009 (30 cap),
 * FR-010 (weight 40-300, optional), FR-008/R9 (Stepper ranges, basis switch resets the range), Edge (retry reuses the id,
 * removed while open), navigation table (focus the name field; discard if changed; Admin tab leaves).
 * Ids (Appendix A): division-name, division-basis-grade, division-basis-age, division-{from,to}-{dec,inc,value},
 * division-weight, division-save, division-remove, division-remove-confirm, division-error, division-conflict.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import EditDivision from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]";
import NewDivision from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/new";
import { formatWhen } from "@/features/common/format";
import { allText, fill, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  controls,
  DID,
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  fullWorld,
  loseAdminAccess,
  ORG1,
  SID,
  season,
  seasonsPath,
  seasonsWorld,
  thirtyDivisions,
} from "../seasons-support";

const addOpen = (api = newApi(fullWorld()), extra = {}, seasonId: string = SID.fall27) =>
  renderApp(<NewDivision />, { api, params: { orgId: ORG1, seasonId }, ...extra });
const editOpen = (
  api = newApi(fullWorld()),
  extra = {},
  divisionId: string = DID(1),
  seasonId: string = SID.fall27,
) => renderApp(<EditDivision />, { api, params: { orgId: ORG1, seasonId, divisionId }, ...extra });
type R = Awaited<ReturnType<typeof addOpen>>;

const divs = (seasonId: string = SID.fall27) => `${seasonsPath()}/${seasonId}/divisions`;
const posts = (r: R, seasonId?: string) =>
  r.api.callsTo("POST", divs(seasonId)).map((c) => c.body as Record<string, unknown>);
const patches = (r: R, id: string = DID(1)) =>
  r.api.callsTo("PATCH", `${divs()}/${id}`).map((c) => c.body as Record<string, unknown>);
const val = (r: R, id: string) => textOf(r.byTestId(id));
const clear = (r: R, id: string) => userEvent.clear(r.byTestId(id));
const SEASON_HREF = `/(tabs)/admin/${ORG1}/seasons/${SID.fall27}`;

describe("[US1-4] add a division: the form", () => {
  it("focuses the name field with the keyboard; title 'Add a division'; no Remove", async () => {
    const r = await addOpen();
    expect(r.focus.testID()).toBe("division-name");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(allText(r)).toContain("Add a division");
    expect(r.queryByTestId("division-remove")).toBeNull();
  });

  it("starts By grade, with the range just above the highest grade division (research R9)", async () => {
    // Fall 2027's grade divisions end at 6 (a Team / B Team 5-6): nextDivisionDefaults gives from 7, to 8.
    const r = await addOpen();
    expect(r.byTestId("division-basis-grade").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(val(r, "division-from-value")).toBe("7th");
    expect(val(r, "division-to-value")).toBe("8th");
  });

  it("in an empty season the range starts at the bottom: K to 1st", async () => {
    const r = await addOpen(newApi(fullWorld()), {}, SID.fall28);
    expect(val(r, "division-from-value")).toBe("K");
    expect(val(r, "division-to-value")).toBe("1st");
  });

  it("switching to By age resets the range to the age defaults (no age division yet in an empty season: 3-4), and back to grade", async () => {
    const r = await addOpen(newApi(fullWorld()), {}, SID.fall28);
    await press(r, "division-from-inc");
    await press(r, "division-basis-age");
    expect(val(r, "division-from-value")).toBe("3");
    expect(val(r, "division-to-value")).toBe("4");
    await press(r, "division-basis-grade");
    expect(val(r, "division-from-value")).toBe("K");
    expect(val(r, "division-to-value")).toBe("1st");
  });

  it("By age defaults continue above the existing age division (7U is 7-8 -> 9-10)", async () => {
    const r = await addOpen();
    await press(r, "division-basis-age");
    expect(val(r, "division-from-value")).toBe("9");
    expect(val(r, "division-to-value")).toBe("10");
  });
});

describe("[US1-4] [US1-5] save a new division", () => {
  it("posts name, basis, range and weight with a client id, then returns to the season page", async () => {
    const r = await addOpen();
    await fill(r, "division-name", "7th–8th");
    await fill(r, "division-weight", "135");
    await press(r, "division-save");
    const [b] = posts(r);
    expect(b).toMatchObject({
      name: "7th–8th",
      basis: "grade",
      rangeFrom: 7,
      rangeTo: 8,
      weightLimitLb: 135,
    });
    expect(b?.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(r.router.wentBack()).toBe(true);
    const cached = r.queryClient.getQueryData(queryKeys.season(ORG1, SID.fall27)) as {
      divisions: Array<{ name: string }>;
    };
    expect(cached.divisions.map((d) => d.name)).toContain("7th–8th");
  });

  it("an empty weight means no limit (null)", async () => {
    const r = await addOpen();
    await fill(r, "division-name", "7th–8th");
    await press(r, "division-save");
    expect(posts(r)[0]?.weightLimitLb).toBeNull();
  });

  it("the steppers move the range; an age division is sent with basis age", async () => {
    const r = await addOpen();
    await press(r, "division-basis-age");
    await press(r, "division-to-inc");
    await fill(r, "division-name", "9U");
    await press(r, "division-save");
    expect(posts(r)[0]).toMatchObject({ basis: "age", rangeFrom: 9, rangeTo: 11 });
  });

  it("a retry after a lost answer sends the same division id and ends on the season page", async () => {
    const api = newApi(fullWorld());
    const r = await addOpen(api);
    await fill(r, "division-name", "7th–8th");
    controls(api).commitThenDropResponse("addDivision");
    await press(r, "division-save");
    expect(r.router.wentBack()).toBe(false);
    await press(r, "division-save");
    const bodies = posts(r);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]?.id).toBe(bodies[0]?.id);
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[US1-6] validation (same rules as the database)", () => {
  it("empty name", async () => {
    const r = await addOpen();
    await press(r, "division-save");
    expect(allText(r)).toContain("Enter a division name.");
    expect(posts(r)).toHaveLength(0);
  });

  it("a 'to' grade below the 'from' grade", async () => {
    const r = await addOpen();
    await fill(r, "division-name", "X");
    await press(r, "division-from-inc"); // from 8, to 8 still valid
    await press(r, "division-from-inc"); // from 9 > to 8
    await press(r, "division-save");
    expect(allText(r)).toMatch(/The “to” grade can.t be below the “from” grade\./);
    expect(posts(r)).toHaveLength(0);
  });

  it("a 'to' age below the 'from' age", async () => {
    const r = await addOpen();
    await press(r, "division-basis-age");
    await fill(r, "division-name", "X");
    await press(r, "division-from-inc");
    await press(r, "division-from-inc");
    await press(r, "division-from-inc"); // from 12 > to 10
    await press(r, "division-save");
    expect(allText(r)).toMatch(/The “to” age can.t be below the “from” age\./);
    expect(posts(r)).toHaveLength(0);
  });

  it.each(["39", "301", "0"])("weight %s is outside 40-300", async (w) => {
    const r = await addOpen();
    await fill(r, "division-name", "X");
    await fill(r, "division-weight", w);
    await press(r, "division-save");
    expect(allText(r)).toContain("Enter a whole number from 40 to 300, or leave it empty.");
    expect(posts(r)).toHaveLength(0);
  });

  it.each(["40", "300"])("weight %s (the limits themselves) is accepted", async (w) => {
    const r = await addOpen();
    await fill(r, "division-name", "X");
    await fill(r, "division-weight", w);
    await press(r, "division-save");
    expect(posts(r)[0]?.weightLimitLb).toBe(Number(w));
  });

  it("[name_taken] a name already used in this season (any case) is refused at the name field", async () => {
    const r = await addOpen();
    await fill(r, "division-name", "K–2ND"); // "K–2nd" exists
    await press(r, "division-save");
    expect(textOf(r.byTestId("division-name-error"))).toBe(
      "Another division in this season is called K–2ND.",
    );
    expect(r.router.wentBack()).toBe(false);
  });

  it("the same name is fine in another season (Fall 2026 also has '3rd–4th')", async () => {
    const r = await addOpen(newApi(fullWorld()), {}, SID.fall28);
    await fill(r, "division-name", "3rd–4th");
    await press(r, "division-save");
    expect(r.router.wentBack()).toBe(true);
  });

  it("[FR-009] a stale form at the cap shows the 30-division text", async () => {
    const full = season({ id: SID.fall27, name: "Fall 2027", divisions: thirtyDivisions() });
    const r = await addOpen(newApi(seasonsWorld({ org1: [full] })));
    await fill(r, "division-name", "One too many");
    await press(r, "division-save");
    expect(textOf(r.byTestId("division-error"))).toBe("A season can have up to 30 divisions.");
  });

  it("[season_archived] a form for an archived season says to restore it", async () => {
    const r = await addOpen(newApi(fullWorld()), {}, SID.fall26);
    await fill(r, "division-name", "X");
    await press(r, "division-save");
    expect(textOf(r.byTestId("division-error"))).toBe(
      "This season is archived. Restore it to make changes.",
    );
  });
});

describe("[US3-2] edit a division", () => {
  it("focuses the name field; title 'Edit division'; prefilled; Remove offered", async () => {
    const r = await editOpen(); // 3rd–4th, grades 3-4, max 100 lb
    expect(r.focus.testID()).toBe("division-name");
    expect(allText(r)).toContain("Edit division");
    expect(r.byTestId("division-name").props.value).toBe("3rd–4th");
    expect(val(r, "division-from-value")).toBe("3rd");
    expect(val(r, "division-to-value")).toBe("4th");
    expect(r.byTestId("division-weight").props.value).toBe("100");
    expect(r.byTestId("division-basis-grade").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(r.queryByTestId("division-remove")).not.toBeNull();
  });

  it("an age division opens By age", async () => {
    const r = await editOpen(newApi(fullWorld()), {}, DID(5)); // 7U
    expect(r.byTestId("division-basis-age").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(val(r, "division-from-value")).toBe("7");
    expect(val(r, "division-to-value")).toBe("8");
  });

  it("Save sends the change with the loaded version and returns to the season page", async () => {
    const r = await editOpen();
    await press(r, "division-to-inc");
    await clear(r, "division-weight");
    await fill(r, "division-weight", "125");
    await press(r, "division-save");
    expect(patches(r)).toHaveLength(1);
    expect(patches(r)[0]).toMatchObject({
      expectedVersion: 1,
      rangeFrom: 3,
      rangeTo: 5,
      weightLimitLb: 125,
    });
    expect(r.router.wentBack()).toBe(true);
  });

  it("clearing the weight sends null (no limit)", async () => {
    const r = await editOpen();
    await clear(r, "division-weight");
    await press(r, "division-save");
    expect(patches(r)[0]).toMatchObject({ weightLimitLb: null, expectedVersion: 1 });
  });

  it("[SC-003] a division of another org is gone (410): 'This division was removed.'", async () => {
    const r = await editOpen(newApi(fullWorld()), {}, DID(50));
    expect(r.announcements).toContain("This division was removed.");
  });
});

describe("[US3-3] remove a division", () => {
  it("asks 'Remove 3rd–4th from Fall 2027?' and removes with the version only after Remove", async () => {
    const r = await editOpen();
    await press(r, "division-remove");
    expect(allText(r)).toContain("Remove 3rd–4th from Fall 2027?");
    expect(r.api.callsTo("POST", `${divs()}/${DID(1)}/remove`)).toHaveLength(0);
    await press(r, "division-remove-confirm");
    expect(r.api.callsTo("POST", `${divs()}/${DID(1)}/remove`)[0]?.body).toEqual({
      expectedVersion: 1,
    });
    expect(r.router.wentBack()).toBe(true);
  });

  it("cancelling keeps the division", async () => {
    const r = await editOpen();
    await press(r, "division-remove");
    await press(r, "division-remove-cancel");
    expect(r.api.callsTo("POST", `${divs()}/${DID(1)}/remove`)).toHaveLength(0);
  });
});

describe("[US3-6] [FR-014] edit conflict: who and when are separate choices", () => {
  const FIVE_MIN = 5 * 60 * 1000;
  const cases = [
    [
      "exactly 5 minutes ago, named",
      FIVE_MIN,
      { name: "Marcus Lee", isMe: false as const },
      "Marcus Lee",
      "moment",
    ],
    [
      "5 minutes 1 second ago, named",
      FIVE_MIN + 1000,
      { name: "Marcus Lee", isMe: false as const },
      "Marcus Lee",
      "time",
    ],
    ["exactly 5 minutes ago, no name", FIVE_MIN, null, "Another admin", "moment"],
    ["5 minutes 1 second ago, no name", FIVE_MIN + 1000, null, "Another admin", "time"],
  ] as const;

  it.each(cases)("%s", async (_n, ago, by, who, when) => {
    const api = newApi(fullWorld());
    const r = await editOpen(api);
    const changedAt = new Date(Date.now() - ago).toISOString();
    controls(api).changeAsOtherAdmin(DID(1), { by, at: changedAt, patch: { weightLimitLb: 125 } });
    await fill(r, "division-name", " Varsity");
    await press(r, "division-save");
    const banner = r.byTestId("division-conflict");
    expect(
      banner.props.accessibilityRole === "alert" ||
        banner.props.role === "alert" ||
        banner.props.accessibilityLiveRegion,
    ).toBeTruthy();
    const text = textOf(banner);
    const wording = when === "moment" ? "a moment ago" : `at ${formatWhen(changedAt)}`;
    expect(text).toContain(`${who} changed this ${wording}.`);
    expect(text).toContain("Here's what's saved now.");
    if (when === "moment") expect(text).not.toMatch(/changed this at /);
    else expect(text).not.toContain("a moment ago");
  });

  it("shows the saved values (found by id in the current season), keeps nothing overwritten, and saving again uses the new version", async () => {
    const api = newApi(fullWorld());
    const r = await editOpen(api);
    controls(api).changeAsOtherAdmin(DID(1), {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date(Date.now() - 60_000).toISOString(),
      patch: { weightLimitLb: 125 },
    });
    await fill(r, "division-name", " Varsity");
    await press(r, "division-save");
    expect(patches(r)).toHaveLength(1);
    expect(r.router.wentBack()).toBe(false);
    expect(r.byTestId("division-weight").props.value).toBe("125");
    expect(r.byTestId("division-name").props.value).toBe("3rd–4th");
    await fill(r, "division-name", " Varsity");
    await press(r, "division-save");
    expect(patches(r)).toHaveLength(2);
    expect(patches(r)[1]).toMatchObject({ name: "3rd–4th Varsity", expectedVersion: 2 });
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[Edge] removed while open (410 gone)", () => {
  it("Save after another admin removed the division: 'This division was removed.' and back to the season page", async () => {
    const api = newApi(fullWorld());
    const r = await editOpen(api);
    controls(api).removeAsOtherAdmin(DID(1));
    await fill(r, "division-name", "X");
    await press(r, "division-save");
    expect(r.announcements).toContain("This division was removed.");
    expect(r.router.wentBack() || r.router.hrefs().includes(SEASON_HREF)).toBe(true);
  });
});

describe("[nav] discard", () => {
  it("unchanged: leaving asks nothing", async () => {
    const r = await addOpen();
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });

  it("changed: asks 'Discard changes?'; Keep editing stays, Discard leaves", async () => {
    const r = await editOpen();
    await fill(r, "division-name", "X");
    await r.nav.requestBack();
    expect(allText(r)).toContain("Discard changes?");
    await press(r, "discard-cancel");
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("the Admin tab tap with typed input leaves without asking", async () => {
    const r = await addOpen();
    await fill(r, "division-name", "7th");
    await expectLeavesViaAdminTab(r);
  });
});

describe("[PE-1] a background refetch does not take the typing away", () => {
  it("keeps what was typed when a newer version arrives; saving then shows the conflict banner (FR-014)", async () => {
    const api = newApi(fullWorld());
    const r = await editOpen(api);
    await fill(r, "division-name", " Varsity");
    controls(api).changeAsOtherAdmin(DID(1), {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date().toISOString(),
      patch: { weightLimitLb: 125 },
    });
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.byTestId("division-name").props.value).toBe("3rd–4th Varsity");
    expect(r.byTestId("division-weight").props.value).toBe("100");
    expect(r.queryByTestId("division-conflict")).toBeNull();
    await press(r, "division-save");
    expect(patches(r)[0]).toMatchObject({ expectedVersion: 1 });
    expect(textOf(r.byTestId("division-conflict"))).toContain("Marcus Lee changed this");
    expect(r.byTestId("division-weight").props.value).toBe("125");
  });
});

describe("[PE-6] the caller's own change reads 'You'", () => {
  it("'You changed this a moment ago.' and 'You changed this at <time>.'", async () => {
    for (const ago of [60_000, 3_600_000]) {
      const api = newApi(fullWorld());
      const r = await editOpen(api);
      const changedAt = new Date(Date.now() - ago).toISOString();
      controls(api).changeAsOtherAdmin(DID(1), {
        by: { name: "Alice Rivera", isMe: true },
        at: changedAt,
        patch: { weightLimitLb: 125 },
      });
      await fill(r, "division-name", " Varsity");
      await press(r, "division-save");
      const text = textOf(r.byTestId("division-conflict"));
      expect(text).toContain(
        ago < 300_000
          ? "You changed this a moment ago."
          : `You changed this at ${formatWhen(changedAt)}.`,
      );
      expect(text).not.toContain("Alice");
    }
  });
});

describe("[Audit] no longer an admin", () => {
  it("a 404 says so and goes to Kids (edit and add)", async () => {
    const api = newApi(fullWorld());
    const r = await editOpen(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
    const api2 = newApi(fullWorld());
    const r2 = await addOpen(api2);
    await loseAdminAccess(r2, api2, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r2);
  });
});

itIsAccessibleLargest("[SC-005] [Constitution XI]", "add division", (v) =>
  addOpen(newApi(fullWorld()), v),
);
itIsAccessibleLargest("[SC-005] [Constitution XI]", "edit division", (v) =>
  editOpen(newApi(fullWorld()), v),
);
