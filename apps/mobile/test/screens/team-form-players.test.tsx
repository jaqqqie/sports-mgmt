/**
 * [US5-AS3, US5-AS4, FR-008, SC-007] Move, archive and delete refused while the team has players
 * (`.../seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/edit`, 005's Edit team form).
 * Wording (contracts/api.md "Wording"): `<team> has <n> players. Take them off the team first, then try again.` (1: `has 1 player`) with an `OK` button (an OK-only dialog like 006's
 * `team-delete-refused`). The pre-check reads `SeasonDetail.Team.playerCount` (only `TeamForm` reads it); a server 409 `team_has_players` with `error.playerCount` shows the same dialog.
 * With no players, 005's flows work as today. Test ids proposed: team-has-players-dialog, team-has-players-words, team-has-players-confirm; 005's team-division-option, team-save,
 * team-archive, team-delete (and their -dialog/-confirm) stay.
 * Excluded from jest and tsc until T040 lands the dialog.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import EditTeam from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/edit";
import type { RenderedApp } from "../_helpers";
import { allText, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import { fall27, G, ORG1, SID, seasonsPath, TID, team, teamsWorld } from "../seasons-support";

const base = `${seasonsPath()}/${SID.fall27}`;
const teamPath = (id: number, ...rest: string[]) => [`${base}/teams/${TID(id)}`, ...rest].join("/");
const withCount = (n: number | null) =>
  teamsWorld(
    fall27({
      g34: [
        team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
        team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34 }),
        team({ id: TID(3), name: "3rd–4th White", divisionId: G.g34, playerCount: n } as never),
      ],
    }),
  );
const open = (api = newApi(withCount(2)), teamId = 3) =>
  renderApp(<EditTeam />, {
    api,
    params: { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34, teamId: TID(teamId) },
  });
const REFUSAL = /3rd–4th White has 2 players\.?\s*Take them off the team first, then try again\./;
const dialog = "team-has-players-dialog";
async function pickDivision(r: RenderedApp, name: string): Promise<void> {
  const hit = r.view
    .getAllByTestId("team-division-option")
    .find((n) => n.props.accessibilityLabel === name);
  if (!hit) throw new Error(`No division option ${name}`);
  await userEvent.press(hit);
  await r.settle();
}
const sent = (r: RenderedApp, method: "PATCH" | "POST", p: string) => r.api.callsTo(method, p);

/** The real API answers `error.playerCount`; the shared fake's `fail()` has no field for it, so this wraps `handle` like `registrations.ts` does. */
function refuseWithPlayers(
  api: ReturnType<typeof newApi>,
  path: string,
  method: string,
  n: number,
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
          error: { code: "team_has_players", message: "fake", playerCount: n },
        }),
        text: async () => "",
      };
    return inner(input, init);
  };
}

describe("[US5-AS3] a team with players is refused, from the pre-check", () => {
  it("move: Save with another division shows the refusal with OK; nothing is sent; the form stays", async () => {
    const r = await open();
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(REFUSAL);
    expect(textOf(r.byTestId("team-has-players-confirm"))).toBe("OK");
    expect(r.queryByTestId("team-has-players-cancel")).toBeNull();
    expect(sent(r, "PATCH", teamPath(3))).toHaveLength(0);
    expect(r.router.wentBack()).toBe(false);
  });
  it("archive: shows the refusal instead of 'Archive 3rd–4th White?'; nothing is sent", async () => {
    const r = await open();
    await press(r, "team-archive");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(r.queryByTestId("team-archive-dialog")).toBeNull();
    expect(allText(r)).toMatch(REFUSAL);
    expect(sent(r, "POST", teamPath(3, "archive"))).toHaveLength(0);
  });
  it("delete: shows the refusal instead of 'Delete …?'; nothing is sent", async () => {
    const r = await open();
    await press(r, "team-delete");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(r.queryByTestId("team-delete-dialog")).toBeNull();
    expect(allText(r)).toMatch(REFUSAL);
    expect(sent(r, "POST", teamPath(3, "delete"))).toHaveLength(0);
  });
  it("OK closes the dialog; the form is as it was, nothing sent, no navigation", async () => {
    const r = await open();
    await press(r, "team-delete");
    await press(r, "team-has-players-confirm");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(sent(r, "POST", teamPath(3, "delete"))).toHaveLength(0);
    expect(r.router.wentBack()).toBe(false);
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toEqual([]);
  });
  it("one player reads '… has 1 player. Take them off the team first, then try again.'", async () => {
    const r = await open(newApi(withCount(1)));
    await press(r, "team-archive");
    expect(allText(r)).toMatch(
      /3rd–4th White has 1 player\.?\s*Take them off the team first, then try again\./,
    );
  });
  it("a rename alone is not a move: it saves even with players", async () => {
    const r = await open();
    await userEvent.clear(r.byTestId("team-name"));
    await userEvent.type(r.byTestId("team-name"), "3rd–4th Platinum");
    await press(r, "team-save");
    expect(r.queryByTestId(dialog)).toBeNull();
    expect(sent(r, "PATCH", teamPath(3))).toHaveLength(1);
  });
});

describe("[US5-AS4] a team with no players works as today", () => {
  it("playerCount 0: Archive asks 'Archive 3rd–4th White?' and Delete asks as before", async () => {
    const a = await open(newApi(withCount(0)));
    await press(a, "team-archive");
    expect(a.queryByTestId("team-archive-dialog")).not.toBeNull();
    expect(a.queryByTestId(dialog)).toBeNull();
    const d = await open(newApi(withCount(0)));
    await press(d, "team-delete");
    expect(d.queryByTestId("team-delete-dialog")).not.toBeNull();
    expect(d.queryByTestId(dialog)).toBeNull();
  });
  it("playerCount 0: a move to another division is sent", async () => {
    const r = await open(newApi(withCount(0)));
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(sent(r, "PATCH", teamPath(3))[0]?.body).toEqual({
      expectedVersion: 1,
      divisionId: G.g5,
    });
    expect(r.queryByTestId(dialog)).toBeNull();
  });
  it("playerCount null (a reader without registrations.read): the form does not pre-check; the service decides", async () => {
    const r = await open(newApi(withCount(null)));
    await press(r, "team-archive");
    expect(r.queryByTestId("team-archive-dialog")).not.toBeNull();
    expect(r.queryByTestId(dialog)).toBeNull();
  });
});

describe("[US5-AS3, FR-008] the service refuses even when the app's view is stale", () => {
  it("409 team_has_players on archive: the same dialog, with the count from error.playerCount", async () => {
    const api = newApi(withCount(0));
    refuseWithPlayers(api, teamPath(3, "archive"), "POST", 2);
    const r = await open(api);
    await press(r, "team-archive");
    await press(r, "team-archive-confirm");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(REFUSAL);
    expect(r.queryByTestId("team-error")).toBeNull();
    expect(r.router.wentBack()).toBe(false);
  });
  it("409 team_has_players on delete shows it too", async () => {
    const api = newApi(withCount(0));
    refuseWithPlayers(api, teamPath(3, "delete"), "POST", 2);
    const r = await open(api);
    await press(r, "team-delete");
    await press(r, "team-delete-confirm");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(REFUSAL);
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toEqual([]);
  });
  it("409 team_has_players on a move shows it too; the count in the words is the server's (3), not the stale 0", async () => {
    const api = newApi(withCount(0));
    refuseWithPlayers(api, teamPath(3), "PATCH", 3);
    const r = await open(api);
    await pickDivision(r, "5th");
    await press(r, "team-save");
    expect(r.queryByTestId(dialog)).not.toBeNull();
    expect(allText(r)).toMatch(
      /3rd–4th White has 3 players\.?\s*Take them off the team first, then try again\./,
    );
    expect(r.router.wentBack()).toBe(false);
  });
});

describe("[SC-007] accessibility", () => {
  it("the refusal is read as one alert and its OK is a button", async () => {
    const r = await open();
    await press(r, "team-delete");
    const words = r.byTestId("team-has-players-words");
    expect(words.props.accessibilityRole ?? words.props.role).toBe("alert");
    expect(String(words.props.accessibilityLabel)).toMatch(REFUSAL);
    expect(r.focus.testID()).toBe("team-has-players-words");
  });
});
