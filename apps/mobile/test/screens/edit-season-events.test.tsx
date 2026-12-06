/**
 * [US6-AS4, US6-AS5, FR-014, SC-007, XI] Edit season refused while events would fall outside the new dates
 * (`@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/edit`, 004's form).
 * Wording (contracts/api.md "Wording" row "Season events outside"): `<n> events fall outside <Aug 3> – <Nov 7, 2027>. Move or delete them first.` (`1 event falls`) with `OK`.
 * The dates are the range the admin typed (the new start and end), the count is the server's `error.eventCount` on the 409 `season_events_outside` (Navy's two events in
 * the spec's example); the app never counts events. OK closes the dialog and the form stays as typed, nothing saved.
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (season-events-outside-dialog / -words / -confirm); 004's season-edit-* stay.
 * Wraps `handle` the way `team-form-players.test.tsx` does (the shared fake's `fail()` has no `eventCount`).
 */
import { describe, expect, it } from "@jest/globals";
import Edit from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/edit";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import { expectTapTargets, headersIn } from "../schedules-support";
import { fullWorld, ORG1, pickDate, SID, seasonsPath } from "../seasons-support";

const PATCH = `${seasonsPath()}/${SID.fall27}`;
const open = (api = newApi(fullWorld())) =>
  renderApp(<Edit />, { api, params: { orgId: ORG1, seasonId: SID.fall27 } });
const patches = (r: RenderedApp) => r.api.callsTo("PATCH", PATCH);
const dialog = "season-events-outside-dialog";

function refuse(api: ReturnType<typeof newApi>, eventCount: number) {
  const impl = api as unknown as {
    handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
  };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, init) => {
    const url = new URL(String(input));
    if ((init?.method ?? "GET").toUpperCase() === "PATCH" && url.pathname === PATCH)
      return {
        ok: false,
        status: 409,
        json: async () => ({
          error: { code: "season_events_outside", message: "fake", eventCount },
        }),
        text: async () => "",
      };
    return inner(input, init);
  };
}

describe("[US6-AS4, FR-014] the refusal", () => {
  it("a shorter end: '2 events fall outside Aug 3 – Nov 7, 2027. Move or delete them first.' with OK; the count is the server's", async () => {
    const api = newApi(fullWorld());
    refuse(api, 2);
    const r = await open(api);
    await pickDate(r, "season-edit-end", "2027-11-07");
    await press(r, "season-edit-save");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(
      /2 events fall outside Aug 3 – Nov 7, 2027\.\s*Move or delete them first\./,
    );
    expect(textOf(r.byTestId("season-events-outside-confirm"))).toBe("OK");
    expect(r.queryByTestId("season-events-outside-cancel")).toBeNull();
    expect(r.queryByTestId("season-edit-error")).toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });

  it("a later start shows the typed range too: 'outside Aug 10 – Nov 14, 2027'", async () => {
    const api = newApi(fullWorld());
    refuse(api, 5);
    const r = await open(api);
    await pickDate(r, "season-edit-start", "2027-08-10");
    await press(r, "season-edit-save");
    expect(allText(r)).toMatch(/5 events fall outside Aug 10 – Nov 14, 2027\./);
  });

  it("one event reads '1 event falls outside …'", async () => {
    const api = newApi(fullWorld());
    refuse(api, 1);
    const r = await open(api);
    await pickDate(r, "season-edit-end", "2027-11-07");
    await press(r, "season-edit-save");
    expect(allText(r)).toMatch(/1 event falls outside Aug 3 – Nov 7, 2027\./);
    expect(allText(r)).not.toMatch(/1 events/);
  });

  it("OK closes the dialog; the form keeps the typed end date; nothing else was saved; no navigation", async () => {
    const api = newApi(fullWorld());
    refuse(api, 2);
    const r = await open(api);
    await pickDate(r, "season-edit-end", "2027-11-07");
    await press(r, "season-edit-save");
    await press(r, "season-events-outside-confirm");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(String(r.byTestId("season-edit-end").props.accessibilityLabel)).toBe(
      "End date, November 7, 2027",
    );
    expect(r.router.wentBack()).toBe(false);
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toEqual([]);
  });
});

describe("[US6-AS5] a change that keeps every event inside saves as today", () => {
  it("a later end saves, goes back, and shows no dialog; the shorter end beside it is refused", async () => {
    const refused = newApi(fullWorld());
    refuse(refused, 2);
    const bad = await open(refused);
    await pickDate(bad, "season-edit-end", "2027-11-07");
    await press(bad, "season-edit-save");
    expect(bad.queryByTestId(dialog)).not.toBeNull();
    const r = await open();
    await pickDate(r, "season-edit-end", "2027-11-21");
    await press(r, "season-edit-save");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(patches(r)).toHaveLength(1);
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("[XI] accessibility of the refusal", () => {
  it("focus lands on the dialog's words; its title is a header; OK reaches 44 pt", async () => {
    const api = newApi(fullWorld());
    refuse(api, 2);
    const r = await open(api);
    await pickDate(r, "season-edit-end", "2027-11-07");
    await press(r, "season-edit-save");
    expect(r.focus.testID()).toBe("season-events-outside-words");
    expect(headersIn(r.byTestId(dialog))).toBeGreaterThan(0);
    expectTapTargets(r, "season-events-outside-confirm");
  });
  itIsAccessibleLargest("[XI]", "Edit season with the events refusal", async () => {
    const api = newApi(fullWorld());
    refuse(api, 2);
    const r = await open(api);
    await pickDate(r, "season-edit-end", "2027-11-07");
    await press(r, "season-edit-save");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    return r;
  });
});
