/**
 * [US6-AS1, US6-AS2, US6-AS3, FR-012, FR-013, SC-007, XI] Move, archive and delete refused while the team has events
 * (`.../seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/edit`, 005's Edit team form, after 010's players dialog).
 * Wording (contracts/api.md "Wording" row "Team has events"): move and archive `<team> has <n> events to come. Cancel or delete them first, then try again.` (`1 event`),
 * delete `<team> has events on its schedule. Archive it instead.`, one `OK` button (an OK-only dialog like 010's `team-has-players`). The app has no count of events, so the
 * refusal is the server's 409 `team_has_events` with `error.eventCount` (archive and move count the events to come that are not cancelled, delete any event; the count is
 * never recomputed here). When 010's players pre-check applies too, the players dialog comes first and nothing is sent.
 * Ids: `e2e/flows/TESTIDS.md` "011 Schedules test ids" (team-has-events-dialog / -words / -confirm); 005's team-division-option, team-save, team-archive, team-delete stay.
 * The shared fake's `fail()` has no `eventCount`, so this wraps `handle` the way `team-form-players.test.tsx` does.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import EditTeam from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/edit";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import { expectTapTargets, headersIn } from "../schedules-support";
import { fall27, G, ORG1, SID, seasonsPath, TID, team, teamsWorld } from "../seasons-support";

const base = `${seasonsPath()}/${SID.fall27}`;
const teamPath = (id: number, ...rest: string[]) => [`${base}/teams/${TID(id)}`, ...rest].join("/");
const world = (playerCount: number | null = null) =>
  teamsWorld(
    fall27({
      g34: [
        team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
        team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34 }),
        team({ id: TID(3), name: "3rd–4th White", divisionId: G.g34, playerCount } as never),
      ],
    }),
  );
const open = (api = newApi(world()), teamId = 3) =>
  renderApp(<EditTeam />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34, teamId: TID(teamId) },
  });
const dialog = "team-has-events-dialog";
const sent = (r: RenderedApp, method: "PATCH" | "POST", p: string) => r.api.callsTo(method, p);
async function pickDivision(r: RenderedApp, name: string): Promise<void> {
  const hit = r.view
    .getAllByTestId("team-division-option")
    .find((n) => n.props.accessibilityLabel === name);
  if (!hit) throw new Error(`No division option ${name}`);
  await userEvent.press(hit);
  await r.settle();
}

/** The real API answers `error.eventCount` with 409 `team_has_events`; the shared fake's `fail()` has no field for it. */
function refuseWithEvents(
  api: ReturnType<typeof newApi>,
  path: string,
  method: string,
  eventCount?: number,
) {
  const impl = api as unknown as {
    handle(input: unknown, init?: { method?: string; body?: unknown }): Promise<unknown>;
  };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, init) => {
    const url = new URL(String(input));
    if ((init?.method ?? "GET").toUpperCase() === method && url.pathname === path)
      return {
        ok: false,
        status: 409,
        json: async () => ({
          error: {
            code: "team_has_events",
            message: "fake",
            ...(eventCount === undefined ? null : { eventCount }),
          },
        }),
        text: async () => "",
      };
    return inner(input, init);
  };
}
const MOVE = /3rd–4th White has 3 events to come\.\s*Cancel or delete them first, then try again\./;

describe("[US6-AS1] move is refused with the count", () => {
  it("Save with another division: the server's 409 shows '<team> has 3 events to come. …' with OK; the form stays", async () => {
    const api = newApi(world());
    refuseWithEvents(api, teamPath(3), "PATCH", 3);
    const r = await open(api);
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(MOVE);
    expect(textOf(r.byTestId("team-has-events-confirm"))).toBe("OK");
    expect(r.queryByTestId("team-has-events-cancel")).toBeNull();
    expect(r.queryByTestId("team-error")).toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });

  it("without a refusal the same move saves and no dialog shows (005 as today)", async () => {
    const r = await open(newApi(world()));
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(sent(r, "PATCH", teamPath(3))).toHaveLength(1);
    expect(r.router.wentBack()).toBe(true);
  });

  it("one event reads '… has 1 event to come. Cancel or delete them first, then try again.'", async () => {
    const api = newApi(world());
    refuseWithEvents(api, teamPath(3), "PATCH", 1);
    const r = await open(api);
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(allText(r)).toMatch(/3rd–4th White has 1 event to come\./);
    expect(allText(r)).not.toMatch(/1 events/);
  });
});

describe("[US6-AS2] archive is refused with the count", () => {
  it("confirming Archive: 409 shows the refusal with the count from error.eventCount; the confirm dialog is gone", async () => {
    const api = newApi(world());
    refuseWithEvents(api, teamPath(3, "archive"), "POST", 3);
    const r = await open(api);
    await press(r, "team-archive");
    expect(r.queryByTestId("team-archive-dialog")).not.toBeNull();
    await press(r, "team-archive-confirm");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(MOVE);
    expect(r.queryByTestId("team-error")).toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });

  it("OK closes the dialog; the form is as it was; no navigation", async () => {
    const api = newApi(world());
    refuseWithEvents(api, teamPath(3, "archive"), "POST", 3);
    const r = await open(api);
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    await press(r, "team-has-events-confirm");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(r.queryByTestId("team-save")).not.toBeNull();
    expect(r.router.wentBack()).toBe(false);
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toEqual([]);
  });

  it("a team without events archives as today (no dialog after the confirm)", async () => {
    const r = await open(newApi(world()));
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(sent(r, "POST", teamPath(3, "archive"))).toHaveLength(1);
  });
});

describe("[US6-AS3] delete is refused without a count", () => {
  it("'<team> has events on its schedule. Archive it instead.' even when the server sends a count", async () => {
    const api = newApi(world());
    refuseWithEvents(api, teamPath(3, "delete"), "POST", 4);
    const r = await open(api);
    await press(r, "team-delete");
    await press(r, "team-delete-confirm");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(/3rd–4th White has events on its schedule\.\s*Archive it instead\./);
    expect(allText(r)).not.toMatch(/events to come/);
    expect(textOf(r.byTestId("team-has-events-confirm"))).toBe("OK");
  });

  it("a team with no events deletes as today", async () => {
    const r = await open(newApi(world()));
    await press(r, "team-delete");
    await press(r, "team-delete-confirm");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(sent(r, "POST", teamPath(3, "delete"))).toHaveLength(1);
  });
});

describe("[US6-AS1] players first when both apply", () => {
  it("a team with players shows 010's players dialog and sends nothing; the events dialog does not show", async () => {
    const api = newApi(world(2));
    refuseWithEvents(api, teamPath(3), "PATCH", 3);
    const r = await open(api);
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(r.queryByTestId("team-has-players-dialog")).not.toBeNull();
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(sent(r, "PATCH", teamPath(3))).toHaveLength(0);
  });

  it("the same team with no players and the server's events refusal shows the events dialog; the players dialog does not show", async () => {
    const api = newApi(world(0));
    refuseWithEvents(api, teamPath(3), "PATCH", 3);
    const r = await open(api);
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(r.queryByTestId("team-has-players-dialog")).toBeNull();
  });
});

describe("[XI] accessibility of the refusal", () => {
  it("focus lands on the dialog's words; its title is a header; OK reaches 44 pt", async () => {
    const api = newApi(world());
    refuseWithEvents(api, teamPath(3, "archive"), "POST", 3);
    const r = await open(api);
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    expect(r.focus.testID()).toBe("team-has-events-words");
    expect(headersIn(r.byTestId(dialog))).toBeGreaterThan(0);
    expectTapTargets(r, "team-has-events-confirm");
  });
  itIsAccessibleLargest("[XI]", "the Edit team form with the events refusal", async () => {
    const api = newApi(world());
    refuseWithEvents(api, teamPath(3, "archive"), "POST", 3);
    const r = await open(api);
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    return r;
  });
});
