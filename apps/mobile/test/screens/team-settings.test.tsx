/**
 * [040 A5, A6] The team page's settings: rename, move, archive and delete, with 005/006/010/011's rules (one PATCH with the loaded
 * version; who changed it on a conflict; players, coaches and events in the way), what is blocked before a tap, what the service
 * refuses when the page is stale, and where each leaves the stack.
 */
import { describe, expect, it } from "@jest/globals";
import type { SeasonDetail, Team } from "@sm/contracts";
import { userEvent } from "@testing-library/react-native";
import { Text } from "react-native";
import { queryKeys } from "@/api/keys";
import { TeamPage } from "@/features/staff/TeamPage";
import { useDivisionNotice } from "@/features/teams/divisionNotice";
import type { RenderedApp } from "../_helpers";
import { allText, fill, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import { renderApp } from "../render";
import {
  archivedAt,
  archivedTeam,
  controls,
  dismissTos,
  divHref,
  fall27,
  G,
  ORG1,
  SEASON_HREF,
  SID,
  seasonsPath,
  TID,
  team,
  teamsWorld,
  testIdOrder,
} from "../seasons-support";
import { applyNav } from "../stack-sim";
import { teamStaffEntry } from "../staff-support";

type Api = ReturnType<typeof newApi>;
const base = `${seasonsPath()}/${SID.fall27}`;
const path = (id: number, ...rest: string[]) => [`${base}/teams/${TID(id)}`, ...rest].join("/");
const WHITE = 3;

/** 3rd–4th White as given, beside Navy and Gold. */
const world = (white: Partial<Team> = {}, more: Parameters<typeof fall27>[0] = {}) =>
  teamsWorld(
    fall27({
      g34: [
        team({ id: TID(1), name: "3rd–4th Navy", divisionId: G.g34 }),
        team({ id: TID(2), name: "3rd–4th Gold", divisionId: G.g34 }),
        team({ id: TID(WHITE), name: "3rd–4th White", divisionId: G.g34, ...white } as never),
      ],
      ...more,
    }),
  );

function Probe() {
  return <Text testID="division-notice">{useDivisionNotice(G.g34) ?? ""}</Text>;
}
const open = (api: Api = newApi(world()), extra: Record<string, unknown> = {}) => {
  const ids = { orgId: ORG1, seasonId: SID.fall27, divisionId: G.g34, teamId: TID(WHITE) };
  return renderApp(
    <>
      <TeamPage {...ids} />
      <Probe />
    </>,
    { api, params: ids, ...extra },
  );
};

const patches = (r: RenderedApp) => r.api.callsTo("PATCH", path(WHITE)).map((c) => c.body);
const sent = (r: RenderedApp, op: string) => r.api.callsTo("POST", path(WHITE, op));
const heading = (r: RenderedApp) => textOf(r.byTestId("team-page-heading"));
const teamsOf = (r: RenderedApp, divisionId: string) =>
  (r.queryClient.getQueryData(queryKeys.season(ORG1, SID.fall27)) as SeasonDetail).divisions
    .find((d) => d.id === divisionId)
    ?.teams.map((t) => t.name);
const options = (r: RenderedApp) => r.view.queryAllByTestId("team-division-option");
const option = (r: RenderedApp, name: string) => {
  const hit = options(r).find((n) => String(n.props.accessibilityLabel).startsWith(name));
  if (!hit) throw new Error(`No division option ${name}`);
  return hit;
};
const stateOf = (n: { props: Record<string, unknown> }) =>
  (n.props.accessibilityState ?? {}) as { disabled?: boolean; selected?: boolean };
async function rename(r: RenderedApp, name: string) {
  await press(r, "team-rename");
  await userEvent.clear(r.byTestId("team-name"));
  await fill(r, "team-name", name);
  await press(r, "team-save");
}
async function pick(r: RenderedApp, name: string) {
  await press(r, "team-move");
  await userEvent.press(option(r, name));
  await r.settle();
}
async function move(r: RenderedApp, name: string) {
  await pick(r, name);
  await press(r, "team-move-save");
}
async function confirm(r: RenderedApp, op: "archive" | "delete") {
  await press(r, `team-${op}`);
  await press(r, `team-${op}-confirm`);
}
const changeByMarcus = (api: Api, name = "3rd–4th Platinum") =>
  controls(api).changeAsOtherAdmin(TID(WHITE), {
    by: { name: "Marcus Lee", isMe: false },
    at: new Date(Date.now() - 60_000).toISOString(),
    patch: { name },
  });

/** The service's 409 with its count, which the shared fake's `fail()` has no field for. */
function refuse(api: Api, method: string, at: string, error: Record<string, unknown>) {
  const impl = api as unknown as {
    handle(input: unknown, init?: { method?: string }): Promise<unknown>;
  };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, init) =>
    (init?.method ?? "GET").toUpperCase() === method && new URL(String(input)).pathname === at
      ? {
          ok: false,
          status: 409,
          json: async () => ({ error: { message: "fake", ...error } }),
          text: async () => "",
        }
      : inner(input, init);
}

describe("[A5] rename", () => {
  it("opens on the name with the keyboard; saves one PATCH with the loaded version and stays on the page", async () => {
    const r = await open();
    await press(r, "team-rename");
    expect(r.focus.testID()).toBe("team-name");
    expect(r.byTestId("team-name").props.value).toBe("3rd–4th White");
    await userEvent.clear(r.byTestId("team-name"));
    await fill(r, "team-name", "  3rd–4th Platinum ");
    await press(r, "team-save");
    expect(patches(r)).toEqual([{ expectedVersion: 1, name: "3rd–4th Platinum" }]);
    expect(r.queryByTestId("team-rename-sheet")).toBeNull();
    expect(heading(r)).toBe("3rd–4th Platinum");
    expect(r.router.calls).toEqual([]);
    expect(r.focus.testID()).toBe("team-rename");
  });

  it("an unchanged name closes the sheet without a request", async () => {
    const r = await open();
    await press(r, "team-rename");
    await press(r, "team-save");
    expect(patches(r)).toEqual([]);
    expect(r.queryByTestId("team-rename-sheet")).toBeNull();
  });

  it.each([
    ["empty", " "],
    ["another division's team, another case", "5TH GOLD"],
    ["an archived team's", "5th old"],
  ])("a name that can't be used is refused at the field, nothing sent: %s", async (_n, name) => {
    const api = newApi(
      world(
        {},
        {
          g5: [
            team({ id: TID(5), name: "5th Gold", divisionId: G.g5 }),
            team({ id: TID(8), name: "5th Old", divisionId: G.g5, archived: archivedAt }),
          ],
        },
      ),
    );
    const r = await open(api);
    await rename(r, name);
    expect(r.queryByTestId("team-name-error")).not.toBeNull();
    expect(patches(r)).toEqual([]);
  });

  it("changing only the case of its own name is allowed; so is a rename while it has players", async () => {
    const r = await open(newApi(world({ playerCount: 2 })));
    await rename(r, "3rd–4th WHITE");
    expect(patches(r)).toHaveLength(1);
  });

  it("a name taken meanwhile: the service's answer shows at the field", async () => {
    const api = newApi(world());
    api.fail("PATCH", path(WHITE), { status: 409, code: "name_taken", fields: { name: "taken" } });
    const r = await open(api);
    await rename(r, "Aces");
    expect(textOf(r.byTestId("team-name-error"))).toContain("Aces");
    expect(r.byTestId("team-name").props.value).toBe("Aces");
  });
});

describe("[A5] move", () => {
  it("lists this season's divisions with the current one chosen; nothing to save until another is picked", async () => {
    const r = await open();
    await press(r, "team-move");
    expect(options(r)).toHaveLength(5);
    expect(stateOf(option(r, "3rd–4th")).selected).toBe(true);
    expect(stateOf(r.byTestId("team-move-save")).disabled).toBe(true);
  });

  it("saves one PATCH with the division; the page stays, says so at its top and shows the new division", async () => {
    const r = await open();
    await move(r, "5th");
    expect(patches(r)).toEqual([{ expectedVersion: 1, divisionId: G.g5 }]);
    expect(teamsOf(r, G.g5)).toContain("3rd–4th White");
    expect(r.router.calls).toEqual([]);
    expect(textOf(r.byTestId("team-page-division"))).toMatch(/^5th/);
    expect(textOf(r.byTestId("team-page-notice"))).toContain("5th");
    expect(r.focus.testID()).toBe("team-page-notice");
  });

  it("a division with 20 teams, archived ones included, can't be chosen and says why", async () => {
    const g5 = Array.from({ length: 20 }, (_, i) =>
      team({
        id: TID(300 + i),
        name: `Full ${i}`,
        divisionId: G.g5,
        archived: i < 2 ? archivedAt : null,
      }),
    );
    const r = await open(newApi(world({}, { g5 })));
    await press(r, "team-move");
    expect(stateOf(option(r, "5th")).disabled).toBe(true);
    expect(textOf(option(r, "5th"))).toContain("20");
    expect(stateOf(option(r, "6th")).disabled).not.toBe(true);
  });

  it("a division that filled up meanwhile: said under the choice, the sheet stays, the season is read again", async () => {
    const api = newApi(world());
    api.fail("PATCH", path(WHITE), { status: 409, code: "team_limit" });
    const r = await open(api);
    await pick(r, "5th");
    const reads = api.callsTo("GET", base).length;
    await press(r, "team-move-save");
    expect(textOf(r.byTestId("team-division-error"))).toContain("5th");
    expect(r.queryByTestId("team-error")).toBeNull();
    expect(api.callsTo("GET", base).length).toBeGreaterThan(reads);
  });

  it("a division removed meanwhile leaves the list and the choice resets", async () => {
    const api = newApi(world());
    const r = await open(api);
    await pick(r, "5th");
    controls(api).removeAsOtherAdmin(G.g5);
    api.fail("PATCH", path(WHITE), { status: 410, code: "gone", fields: { divisionId: "gone" } });
    await press(r, "team-move-save");
    expect(r.queryByTestId("team-division-error")).not.toBeNull();
    expect(options(r)).toHaveLength(4);
    expect(stateOf(option(r, "3rd–4th")).selected).toBe(true);
    expect(r.router.calls).toEqual([]);
  });
});

describe("[A5] archive and delete ask first", () => {
  it.each(["archive", "delete"] as const)(
    "%s: Cancel sends nothing and returns to the row",
    async (op) => {
      const r = await open();
      await press(r, `team-${op}`);
      expect(allText(r)).toContain("3rd–4th White?");
      await press(r, `team-${op}-cancel`);
      expect(sent(r, op)).toHaveLength(0);
      expect(r.queryByTestId(`team-${op}-dialog`)).toBeNull();
      expect(r.focus.testID()).toBe(`team-${op}`);
    },
  );

  it("Archive stays on the page, which becomes read-only with Restore", async () => {
    const r = await open();
    await confirm(r, "archive");
    expect(sent(r, "archive")[0]?.body).toEqual({ expectedVersion: 1 });
    expect(r.router.calls).toEqual([]);
    expect(r.queryByTestId("team-restore")).not.toBeNull();
    expect(r.queryByTestId("team-settings")).toBeNull();
    expect(r.focus.testID()).toBe("team-page-notice");
  });

  it("Delete leaves for the division page with its notice, and isn't announced as someone else's", async () => {
    const r = await open();
    await confirm(r, "delete");
    expect(sent(r, "delete")[0]?.body).toEqual({ expectedVersion: 1 });
    expect(dismissTos(r)).toEqual([divHref(G.g34)]);
    expect(textOf(r.byTestId("division-notice"))).toContain("3rd–4th White");
    expect(r.announcements).not.toContain("This team was removed.");
    expect(teamsOf(r, G.g34)).not.toContain("3rd–4th White");
  });
});

describe("[A5] the stack after Delete, however the page was reached", () => {
  const page = `${divHref(G.g34)}/teams/${TID(WHITE)}`;
  it.each([
    ["from the division page", ["/seasons", divHref(G.g34), page], ["/seasons", divHref(G.g34)]],
    ["from the Teams tab", ["/admin-teams", page], ["/admin-teams", divHref(G.g34)]],
  ])("%s: one division page on top, no deleted team left behind", async (_n, before, after) => {
    const r = await open();
    await confirm(r, "delete");
    expect(applyNav(before, r.router.calls as never)).toEqual(after);
  });
});

describe("[A6] what is in the way is said before a tap", () => {
  it("players: move, archive and delete aren't buttons that work; rename is", async () => {
    const r = await open(newApi(world({ playerCount: 2 })));
    for (const op of ["move", "archive", "delete"]) {
      expect(stateOf(r.byTestId(`team-${op}`)).disabled).toBe(true);
      expect(textOf(r.byTestId(`team-${op}`))).toContain("2 players");
      await press(r, `team-${op}`);
    }
    expect(r.queryByTestId("team-move-sheet")).toBeNull();
    expect(r.queryByTestId("team-archive-dialog")).toBeNull();
    expect(r.queryByTestId("team-delete-dialog")).toBeNull();
    expect(stateOf(r.byTestId("team-rename")).disabled).not.toBe(true);
  });

  it("a coach, or only an invited one, blocks Delete alone", async () => {
    const staff = [
      teamStaffEntry({
        kind: "invite",
        inviteeName: "Ashley Moore",
        roleKey: "coach",
        position: "assistant",
      }),
    ];
    const r = await open(newApi(world({ staff })));
    expect(stateOf(r.byTestId("team-delete")).disabled).toBe(true);
    expect(stateOf(r.byTestId("team-archive")).disabled).not.toBe(true);
    expect(stateOf(r.byTestId("team-move")).disabled).not.toBe(true);
  });

  it("a player count this adult can't read blocks nothing: the service decides", async () => {
    const r = await open(newApi(world({ playerCount: null })));
    expect(stateOf(r.byTestId("team-archive")).disabled).not.toBe(true);
  });
});

describe("[A6] a stale page: the service refuses, with today's dialogs", () => {
  const cases = [
    ["move", "team_has_players", { playerCount: 3 }, "team-has-players", /3 players/],
    ["archive", "team_has_players", { playerCount: 1 }, "team-has-players", /1 player(?!s)/],
    ["delete", "team_has_players", { playerCount: 2 }, "team-has-players", /2 players/],
    ["move", "team_has_events", { eventCount: 3 }, "team-has-events", /3 events to come/],
    ["archive", "team_has_events", { eventCount: 1 }, "team-has-events", /1 event to come/],
    ["delete", "team_has_events", { eventCount: 4 }, "team-has-events", /events on its schedule/],
    ["delete", "team_has_staff", {}, "team-delete-refused", /still has/],
  ] as const;
  it.each(cases)("%s, %s", async (op, code, counts, id, words) => {
    const api = newApi(world());
    refuse(api, op === "move" ? "PATCH" : "POST", op === "move" ? path(WHITE) : path(WHITE, op), {
      code,
      ...counts,
    });
    const r = await open(api);
    if (op === "move") await move(r, "5th");
    else await confirm(r, op);
    expect(r.queryByTestId(`${id}-dialog`)).not.toBeNull();
    expect(allText(r)).toMatch(words);
    expect(r.queryByTestId("team-error")).toBeNull();
    await press(r, `${id}-confirm`);
    expect(r.queryByTestId(`${id}-dialog`)).toBeNull();
    expect(r.router.calls).toEqual([]);
  });

  it("archived meanwhile: says so, and the page is read again", async () => {
    const api = newApi(world());
    api.fail("PATCH", path(WHITE), { status: 409, code: "team_archived" });
    const r = await open(api);
    const reads = api.callsTo("GET", base).length;
    await rename(r, "Aces");
    expect(r.queryByTestId("team-error")).not.toBeNull();
    expect(api.callsTo("GET", base).length).toBeGreaterThan(reads);
  });
});

describe("[A6] someone else saved first", () => {
  it("rename: who and when, the saved name in the field; saving again uses the new version", async () => {
    const api = newApi(world());
    const r = await open(api);
    changeByMarcus(api);
    await rename(r, "Varsity");
    expect(textOf(r.byTestId("team-conflict"))).toContain("Marcus Lee changed this");
    expect(r.byTestId("team-name").props.value).toBe("3rd–4th Platinum");
    await userEvent.clear(r.byTestId("team-name"));
    await fill(r, "team-name", "Varsity");
    await press(r, "team-save");
    expect(patches(r)).toEqual([
      { expectedVersion: 1, name: "Varsity" },
      { expectedVersion: 2, name: "Varsity" },
    ]);
    expect(heading(r)).toBe("Varsity");
  });

  it("a background refetch doesn't take the typing away, and saving it is still a conflict", async () => {
    const api = newApi(world());
    const r = await open(api);
    await press(r, "team-rename");
    await fill(r, "team-name", " Varsity");
    changeByMarcus(api);
    await r.queryClient.refetchQueries({ queryKey: queryKeys.season(ORG1, SID.fall27) });
    await r.settle();
    expect(r.byTestId("team-name").props.value).toBe("3rd–4th White Varsity");
    await press(r, "team-save");
    expect(r.queryByTestId("team-conflict")).not.toBeNull();
  });

  it("move and archive: the same banner, nothing changed", async () => {
    const api = newApi(world());
    const r = await open(api);
    changeByMarcus(api);
    await move(r, "5th");
    expect(r.queryByTestId("team-conflict")).not.toBeNull();
    expect(teamsOf(r, G.g34)).toContain("3rd–4th Platinum");

    const api2 = newApi(world());
    const a = await open(api2);
    changeByMarcus(api2);
    await confirm(a, "archive");
    expect(a.queryByTestId("team-conflict")).not.toBeNull();
    expect(a.queryByTestId("team-restore")).toBeNull();
  });
});

describe("[review] what the closing Edit route used to give", () => {
  it("Retry in a sheet saves what the sheet shows now, not what failed", async () => {
    const api = newApi(world());
    const r = await open(api);
    api.setOffline(true);
    await rename(r, "Acse");
    api.setOffline(false);
    await userEvent.clear(r.byTestId("team-name"));
    await fill(r, "team-name", "Aces");
    await press(r, "banner-retry");
    expect(patches(r).at(-1)).toEqual({ expectedVersion: 1, name: "Aces" });
    expect(heading(r)).toBe("Aces");
  });

  it("archive and restore read the players and the schedule again (their rights changed)", async () => {
    const r = await open();
    const roster = `${base}/divisions/${G.g34}/roster`;
    const reads = () => [
      r.api.callsTo("GET", roster).length,
      r.api.callsTo("GET", path(WHITE, "schedule")).length,
    ];
    for (const act of [() => confirm(r, "archive"), () => press(r, "team-restore")]) {
      const [players = 0, events = 0] = reads();
      expect(players).toBeGreaterThan(0);
      await act();
      const [playersAfter, eventsAfter] = reads();
      expect(playersAfter).toBeGreaterThan(players);
      expect(eventsAfter).toBeGreaterThan(events);
    }
  });

  it("a refusal keeps the focus on its words; closing it returns to the row", async () => {
    const api = newApi(world());
    refuse(api, "POST", path(WHITE, "archive"), { code: "team_has_events", eventCount: 2 });
    const r = await open(api);
    await confirm(r, "archive");
    expect(r.focus.testID()).toBe("team-has-events-words");
    await press(r, "team-has-events-confirm");
    expect(r.focus.testID()).toBe("team-archive");
  });

  it("a failed Restore is said beside its button, above the coaches", async () => {
    const api = newApi(
      world(archivedTeam({ id: TID(WHITE), name: "3rd–4th White", divisionId: G.g34 })),
    );
    api.fail("POST", path(WHITE, "restore"), { status: 409, code: "season_archived" });
    const r = await open(api);
    await press(r, "team-restore");
    const order = testIdOrder(r);
    expect(order.indexOf("team-error")).toBeGreaterThan(order.indexOf("team-restore"));
    expect(r.view.getAllByTestId("team-error")).toHaveLength(1);
  });

  it("the team is gone but the season can't be read: the failure is said, the sheet stays", async () => {
    const api = newApi(world());
    const r = await open(api);
    api.fail("PATCH", path(WHITE), { status: 410, code: "gone" });
    api.fail("GET", base, { status: 500, code: "internal" }, 9);
    await rename(r, "Aces");
    expect(r.queryByTestId("team-error")).not.toBeNull();
    expect(r.queryByTestId("team-rename-sheet")).not.toBeNull();
    expect(r.router.calls).toEqual([]);
  });
});

describe("[Edge] removed by someone else", () => {
  it("the team: said once, and back to the page it was opened from", async () => {
    const api = newApi(world());
    const r = await open(api);
    controls(api).removeAsOtherAdmin(TID(WHITE));
    await rename(r, "Aces");
    expect(r.announcements.filter((a) => a === "This team was removed.")).toHaveLength(1);
    expect(r.router.calls.map((c) => c.method)).toEqual(["back"]);
  });

  it("its division too: the season page", async () => {
    const api = newApi(world());
    const r = await open(api);
    controls(api).removeAsOtherAdmin(G.g34);
    await confirm(r, "archive");
    expect(dismissTos(r)).toEqual([SEASON_HREF]);
  });
});

itIsAccessibleLargest("[A5]", "team page with the rename sheet", async (v) => {
  const r = await open(newApi(world()), v);
  await press(r, "team-rename");
  return r;
});
itIsAccessibleLargest("[A5]", "team page with the move sheet", async (v) => {
  const r = await open(newApi(world()), v);
  await press(r, "team-move");
  return r;
});
itIsAccessibleLargest("[A6]", "team page with blocked settings", (v) =>
  open(newApi(world({ playerCount: 2 })), v),
);
