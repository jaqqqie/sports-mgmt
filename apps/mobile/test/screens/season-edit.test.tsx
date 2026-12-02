/**
 * T012 [US3] Edit season (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/edit`, params `{ orgId, seasonId }`).
 * US3-1 (edit and save), US3-6 / FR-014 (edit conflict: who and when are two separate choices), FR-001 validation,
 * name_taken, 410 (removed while editing), navigation table (focus the name field; discard if changed; Admin tab leaves).
 * Ids (Appendix A): season-edit-name, season-edit-sport-<sport>, season-edit-start, season-edit-end, season-edit-asof,
 * season-edit-save, season-conflict, discard-{dialog,confirm,cancel}.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import { queryKeys } from "@/api/keys";
import Edit from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/edit";
import { formatWhen } from "@/features/common/format";
import { allText, fill, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  controls,
  expectLeavesViaAdminTab,
  expectNoLongerAdmin,
  fullWorld,
  loseAdminAccess,
  ORG1,
  pickDate,
  SID,
  seasonsPath,
} from "../seasons-support";

const open = (api = newApi(fullWorld()), extra = {}, seasonId: string = SID.fall27) =>
  renderApp(<Edit />, { api, params: { orgId: ORG1, seasonId }, ...extra });
type R = Awaited<ReturnType<typeof open>>;
const patchPath = (id = SID.fall27) => `${seasonsPath()}/${id}`;
const patches = (r: R) =>
  r.api.callsTo("PATCH", patchPath()).map((c) => c.body as Record<string, unknown>);
const label = (r: R, id: string) => String(r.byTestId(id).props.accessibilityLabel);
const clear = async (r: R, id: string) => {
  await userEvent.clear(r.byTestId(id));
};

describe("[US3-1] the form", () => {
  it("focuses the season name field and raises the keyboard; title 'Edit season'", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("season-edit-name");
    expect(r.focus.keyboardRaised()).toBe(true);
    expect(allText(r)).toContain("Edit season");
  });

  it("is prefilled with the saved values", async () => {
    const r = await open();
    expect(r.byTestId("season-edit-name").props.value).toBe("Fall 2027");
    expect(r.byTestId("season-edit-sport-tackle_football").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(label(r, "season-edit-start")).toBe("Start date, August 3, 2027");
    expect(label(r, "season-edit-end")).toBe("End date, November 14, 2027");
    expect(label(r, "season-edit-asof")).toBe("Grades and ages as of, September 1, 2027");
  });

  it("Save sends the change with the version it loaded, then returns to the season page", async () => {
    const r = await open();
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Fall 2027 Tackle");
    await pickDate(r, "season-edit-end", "2027-11-21");
    await press(r, "season-edit-save");
    expect(patches(r)).toHaveLength(1);
    expect(patches(r)[0]).toMatchObject({
      name: "Fall 2027 Tackle",
      endDate: "2027-11-21",
      expectedVersion: 1,
    });
    expect(r.router.wentBack()).toBe(true);
    const cached = r.queryClient.getQueryData(queryKeys.season(ORG1, SID.fall27)) as {
      name: string;
      version: number;
    };
    expect(cached).toMatchObject({ name: "Fall 2027 Tackle", version: 2 });
  });

  it("[FR-001] an empty name is refused at the field; nothing is sent", async () => {
    const r = await open();
    await clear(r, "season-edit-name");
    await press(r, "season-edit-save");
    expect(textOf(r.byTestId("season-edit-name-error"))).toBe("Enter a season name.");
    expect(patches(r)).toHaveLength(0);
  });

  it("[US1-6] an end date before the start is refused at the end field", async () => {
    const r = await open();
    await pickDate(r, "season-edit-end", "2027-07-01");
    await press(r, "season-edit-save");
    expect(textOf(r.byTestId("season-edit-end-error"))).toBe(
      "The end date can't be before the start date.",
    );
    expect(patches(r)).toHaveLength(0);
  });

  it("[name_taken] another season's name (archived included, any case) is refused at the name field", async () => {
    const r = await open();
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "fall 2026"); // Fall 2026 is archived
    await press(r, "season-edit-save");
    expect(textOf(r.byTestId("season-edit-name-error"))).toBe(
      "Another season in this organization is called fall 2026.",
    );
    expect(r.router.wentBack()).toBe(false);
  });

  it("[SC-003] the name of an org 2 season is not taken in org 1", async () => {
    const r = await open();
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Colts Fall 2027");
    await press(r, "season-edit-save");
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[US3-6] [FR-014] edit conflict: the banner's who and when are separate choices", () => {
  const FIVE_MIN = 5 * 60 * 1000;
  // [offset from now in ms, changedBy, expected sentence start]. Exactly 5:00 is "a moment ago" (<= 5 minutes);
  // 5:01 reads the time. The name is chosen independently: null -> "Another admin".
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
    const r = await open(api);
    const changedAt = new Date(Date.now() - ago).toISOString();
    controls(api).changeAsOtherAdmin(SID.fall27, {
      by,
      at: changedAt,
      patch: { endDate: "2027-11-28" },
    });
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Fall 2027 Varsity");
    await press(r, "season-edit-save");
    const banner = r.byTestId("season-conflict");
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

  it("nothing was overwritten; the form shows what is saved now; saving again applies on top of it", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    controls(api).changeAsOtherAdmin(SID.fall27, {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date(Date.now() - 60_000).toISOString(),
      patch: { endDate: "2027-11-28" },
    });
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Fall 2027 Varsity");
    await press(r, "season-edit-save");
    expect(patches(r)).toHaveLength(1);
    expect(r.router.wentBack()).toBe(false);
    // the form now carries the current values (Marcus's end date, the saved name), and the cache has them too
    expect(label(r, "season-edit-end")).toBe("End date, November 28, 2027");
    expect(r.byTestId("season-edit-name").props.value).toBe("Fall 2027");
    const cached = r.queryClient.getQueryData(queryKeys.season(ORG1, SID.fall27)) as {
      version: number;
      endDate: string;
    };
    expect(cached).toMatchObject({ version: 2, endDate: "2027-11-28" });
    // saving again carries the newer version and succeeds
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Fall 2027 Varsity");
    await press(r, "season-edit-save");
    expect(patches(r)).toHaveLength(2);
    expect(patches(r)[1]).toMatchObject({ name: "Fall 2027 Varsity", expectedVersion: 2 });
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[Edge] removed while editing (410 gone)", () => {
  it("Save announces 'This season was deleted.' and goes to the org page", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    controls(api).removeAsOtherAdmin(SID.fall27);
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Fall 2027 Varsity");
    await press(r, "season-edit-save");
    expect(r.announcements).toContain("This season was deleted.");
    expect(r.router.hrefs()).toContain(`/(tabs)/admin/${ORG1}`);
  });
});

describe("[nav] discard", () => {
  it("unchanged: leaving asks nothing", async () => {
    const r = await open();
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });

  it("changed: asks 'Discard changes?'; Keep editing stays, Discard leaves", async () => {
    const r = await open();
    await fill(r, "season-edit-name", "X");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Discard changes?");
    await press(r, "discard-cancel");
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("the Admin tab tap with changes leaves without asking", async () => {
    const r = await open();
    await fill(r, "season-edit-name", "X");
    await expectLeavesViaAdminTab(r);
  });
});

describe("[PE-1] a background refetch does not take the typing away", () => {
  it("keeps what was typed when a newer version arrives; saving then shows the conflict banner (FR-014)", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Fall 2027 Varsity");
    controls(api).changeAsOtherAdmin(SID.fall27, {
      by: { name: "Marcus Lee", isMe: false },
      at: new Date().toISOString(),
      patch: { endDate: "2027-11-28" },
    });
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.byTestId("season-edit-name").props.value).toBe("Fall 2027 Varsity");
    expect(label(r, "season-edit-end")).toBe("End date, November 14, 2027");
    expect(r.queryByTestId("season-conflict")).toBeNull();
    await press(r, "season-edit-save");
    expect(patches(r)[0]).toMatchObject({ expectedVersion: 1 });
    expect(textOf(r.byTestId("season-conflict"))).toContain("Marcus Lee changed this");
    expect(label(r, "season-edit-end")).toBe("End date, November 28, 2027");
  });
});

describe("[PE-6] the caller's own change reads 'You'", () => {
  const conflictBy = async (changedAt: string) => {
    const api = newApi(fullWorld());
    const r = await open(api);
    controls(api).changeAsOtherAdmin(SID.fall27, {
      by: { name: "Alice Rivera", isMe: true },
      at: changedAt,
      patch: { endDate: "2027-11-28" },
    });
    await clear(r, "season-edit-name");
    await fill(r, "season-edit-name", "Fall 2027 Varsity");
    await press(r, "season-edit-save");
    return textOf(r.byTestId("season-conflict"));
  };

  it("'You changed this a moment ago.'", async () => {
    const text = await conflictBy(new Date(Date.now() - 60_000).toISOString());
    expect(text).toContain("You changed this a moment ago. Here's what's saved now.");
    expect(text).not.toContain("Alice");
  });

  it("'You changed this at <time>.'", async () => {
    const at = new Date(Date.now() - 3_600_000).toISOString();
    expect(await conflictBy(at)).toContain(`You changed this at ${formatWhen(at)}.`);
  });
});

describe("[Audit] no longer an admin", () => {
  it("a 404 says so and goes to Kids", async () => {
    const api = newApi(fullWorld());
    const r = await open(api);
    await loseAdminAccess(r, api, queryKeys.season(ORG1, SID.fall27));
    expectNoLongerAdmin(r);
  });
});

itIsAccessibleLargest("[SC-005] [Constitution XI]", "edit season", (v) =>
  open(newApi(fullWorld()), v),
);
