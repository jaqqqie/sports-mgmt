/** 050 A1, A5, A5b, A7: the line on the Sign-ups list, going over the limit, the season's switches and a division's places. */
import { describe, expect, it } from "@jest/globals";
import { within } from "@testing-library/react-native";
import DivisionEdit from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/edit";
import RegistrationPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]";
import List from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/index";
import Settings from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/waitlist";
import { fill, itIsAccessibleLargest, press } from "../_support";
import { DIVS, REG, registrationApi, regSeasonWorld, row } from "../fake-api/registrations";
import { line, lineRow, W, withWaitlist } from "../fake-api/waitlist";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";
import { applyNav } from "../stack-sim";

const params = { orgId: ORG1, seasonId: SID.fall27 };
const entry = (n: number) => W.entry(n);
const api = (initial = line([lineRow(1), lineRow(2), lineRow(3)]), world = regSeasonWorld()) =>
  withWaitlist(registrationApi(world), initial);
const openList = (a: ReturnType<typeof api>) => renderApp(<List />, { api: a, params });
const sent = (a: ReturnType<typeof api>) => a.waitlist.calls.map((c) => c.body);

describe("[050 A5] the line", () => {
  it("offers one child against the version read, then shows Take back, which gives the place up", async () => {
    const a = api();
    const r = await openList(a);
    expect(r.queryByTestId(`waitlist-group-${W.division}`)).not.toBeNull();
    await press(r, `waitlist-offer-${entry(1)}`);
    expect(r.queryByTestId("over-limit-dialog")).toBeNull();
    expect(sent(a)).toEqual([
      { entries: [{ id: entry(1), expectedVersion: 1 }], overLimit: false },
    ]);
    await press(r, `waitlist-take-back-${entry(1)}`);
    expect(sent(a)[1]).toEqual({ expectedVersion: 2 });
    expect(r.queryByTestId(`waitlist-offer-${entry(1)}`)).not.toBeNull();
  });

  it("without the permission to offer there are no actions", async () => {
    const r = await openList(api(line([lineRow(1)], {}, false)));
    expect(r.queryByTestId(`waitlist-row-${entry(1)}`)).not.toBeNull();
    expect(r.queryByTestId(`waitlist-offer-${entry(1)}`)).toBeNull();
    expect(r.queryByTestId(`waitlist-remove-${entry(1)}`)).toBeNull();
  });

  it("removing asks first", async () => {
    const a = api();
    const r = await openList(a);
    await press(r, `waitlist-remove-${entry(2)}`);
    expect(a.waitlist.calls).toHaveLength(0);
    await press(r, "waitlist-remove-ask-confirm");
    expect(a.waitlist.calls[0]?.path).toContain(`${entry(2)}?expectedVersion=1`);
    expect(r.queryByTestId(`waitlist-row-${entry(2)}`)).toBeNull();
  });

  it("Offer several starts from the free places", async () => {
    const a = api(line([lineRow(1), lineRow(2), lineRow(3)], { held: 42, free: 2 }));
    const r = await openList(a);
    await press(r, `waitlist-offer-many-${W.division}`);
    await press(r, "waitlist-several-submit");
    expect((sent(a)[0] as { entries: { id: string }[] }).entries.map((e) => e.id)).toEqual([
      entry(1),
      entry(2),
    ]);
  });
});

describe("[050 A7] going over the limit", () => {
  it("asks first: Cancel sends nothing, confirming sends overLimit", async () => {
    const a = api(line([lineRow(1)], { held: 44, free: 0 }));
    const r = await openList(a);
    await press(r, `waitlist-offer-${entry(1)}`);
    await press(r, "over-limit-cancel");
    expect(a.waitlist.calls).toHaveLength(0);
    await press(r, `waitlist-offer-${entry(1)}`);
    await press(r, "over-limit-confirm");
    expect(sent(a)).toEqual([expect.objectContaining({ overLimit: true })]);
  });

  it("someone else took the place: the same question, then overLimit", async () => {
    const a = api(line([lineRow(1)]));
    a.waitlist.refuse("POST", /offers$/, 409, "division_full");
    const r = await openList(a);
    a.waitlist.state.line = line([lineRow(1)], { held: 44, free: 0 });
    await press(r, `waitlist-offer-${entry(1)}`);
    await press(r, "over-limit-confirm");
    expect(sent(a).map((b) => (b as { overLimit: boolean }).overLimit)).toEqual([false, true]);
  });

  it("placing into a full division asks first", async () => {
    const world = regSeasonWorld();
    const full = world.admin?.seasons?.[ORG1]?.[0]?.divisions.find((d) => d.id === DIVS[2].id);
    Object.assign(full ?? {}, { placeLimit: 1, placesHeld: 1, waitingCount: 0 });
    const a = withWaitlist(
      registrationApi(world, {
        rows: [
          row({
            id: REG.regMia,
            childId: REG.mia,
            firstName: "Mia",
            lastName: "Castillo",
            divisionId: null,
          }),
        ],
      }),
    );
    const r = await renderApp(<RegistrationPage />, {
      api: a,
      params: { ...params, registrationId: REG.regMia },
    });
    const posts = () => a.reg.requests.filter((q) => q.path.endsWith("/division"));
    await press(r, `registration-pick-${DIVS[2].id}`);
    await press(r, "registration-place");
    expect(r.queryByTestId("over-limit-dialog")).not.toBeNull();
    expect(posts()).toHaveLength(0);
    await press(r, "over-limit-confirm");
    expect(posts()[0]?.body).toEqual(expect.objectContaining({ overLimit: true }));
  });
});

describe("[050 A4] placing past children who are waiting", () => {
  const placing = async (division: object) => {
    const world = regSeasonWorld();
    const full = world.admin?.seasons?.[ORG1]?.[0]?.divisions.find((d) => d.id === DIVS[2].id);
    Object.assign(full ?? {}, division);
    const a = withWaitlist(
      registrationApi(world, {
        rows: [
          row({
            id: REG.regMia,
            childId: REG.mia,
            firstName: "Mia",
            lastName: "Castillo",
            divisionId: null,
          }),
        ],
      }),
    );
    const r = await renderApp(<RegistrationPage />, {
      api: a,
      params: { ...params, registrationId: REG.regMia },
    });
    await press(r, `registration-pick-${DIVS[2].id}`);
    await press(r, "registration-place");
    const posts = () => a.reg.requests.filter((q) => q.path.endsWith("/division"));
    return { r, posts };
  };

  it("asks first though a place is free; Cancel sends nothing", async () => {
    const { r, posts } = await placing({ placeLimit: 10, placesHeld: 1, waitingCount: 3 });
    expect(r.queryByTestId("over-limit-dialog")).not.toBeNull();
    await press(r, "over-limit-cancel");
    expect(posts()).toHaveLength(0);
    await press(r, "registration-place");
    await press(r, "over-limit-confirm");
    expect(posts()).toHaveLength(1);
    expect(posts()[0]?.body).not.toHaveProperty("overLimit");
  });

  it("is one question when it also goes over the limit", async () => {
    const { r, posts } = await placing({ placeLimit: 1, placesHeld: 1, waitingCount: 3 });
    await press(r, "over-limit-confirm");
    expect(r.queryByTestId("over-limit-dialog")).toBeNull();
    expect(posts()[0]?.body).toEqual(expect.objectContaining({ overLimit: true }));
  });
});

describe("[050 A5] offering several over the limit", () => {
  it("asks inside the sheet, so nothing is presented while a sheet closes", async () => {
    const a = api(line([lineRow(1), lineRow(2)], { held: 44, free: 0 }));
    const r = await openList(a);
    await press(r, `waitlist-offer-many-${W.division}`);
    await press(r, "waitlist-several-submit");
    const sheet = () => r.byTestId("waitlist-several-sheet");
    expect(within(sheet() as never).queryByTestId("over-limit-dialog")).not.toBeNull();
    await press(r, "over-limit-cancel");
    expect(a.waitlist.calls).toHaveLength(0);
    await press(r, "waitlist-several-submit");
    await press(r, "over-limit-confirm");
    expect(sent(a)).toEqual([expect.objectContaining({ overLimit: true })]);
    expect(r.queryByTestId("waitlist-several-sheet")).toBeNull();
  });
});

describe("[050 A5b] the season's switches", () => {
  it("saves the three settings against the version read and goes back", async () => {
    const a = api();
    const r = await renderApp(<Settings />, { api: a, params });
    await press(r, "waitlist-after-close");
    await press(r, "waitlist-offer-days-inc");
    await press(r, "waitlist-save");
    expect(sent(a)).toEqual([{ expectedVersion: 0, on: true, afterClose: true, offerDays: 4 }]);
    expect(applyNav(["/season", "/season/waitlist"], r.router.calls)).toEqual(["/season"]);
  });

  it("a newer save wins: says so and stays", async () => {
    const a = api();
    a.waitlist.refuse("PUT", /waitlist-setting$/, 409, "edit_conflict");
    const r = await renderApp(<Settings />, { api: a, params });
    await press(r, "waitlist-on");
    await press(r, "waitlist-save");
    expect(r.queryByTestId("waitlist-conflict")).not.toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });

  it("leaving with a change asks first", async () => {
    const r = await renderApp(<Settings />, { api: api(), params });
    await press(r, "waitlist-on");
    await r.nav.requestBack();
    await r.settle();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });
});

describe("[050 A1] Places on a division", () => {
  const open = () =>
    renderApp(<DivisionEdit />, { api: api(), params: { ...params, divisionId: DIVS[2].id } });

  it("refuses 0 and leaves the form", async () => {
    const r = await open();
    await fill(r, "division-places", "0");
    await press(r, "division-save");
    expect(r.router.wentBack()).toBe(false);
  });

  it("saves the number", async () => {
    const a = api();
    const r = await renderApp(<DivisionEdit />, {
      api: a,
      params: { ...params, divisionId: DIVS[2].id },
    });
    await fill(r, "division-places", "44");
    await press(r, "division-save");
    expect(a.callsTo("PATCH", /divisions/)).toEqual([
      expect.objectContaining({ body: expect.objectContaining({ placeLimit: 44 }) }),
    ]);
  });
});

itIsAccessibleLargest("[050]", "the Sign-ups list with a line", (v) =>
  renderApp(<List />, { api: api(), params, ...v }),
);
itIsAccessibleLargest("[050]", "the Waitlist page", (v) =>
  renderApp(<Settings />, { api: api(), params, ...v }),
);
