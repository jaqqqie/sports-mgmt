/**
 * 051 A4: adding clubs, inviting who runs one (also after a lost answer), the league page's ways in, and where Done leaves the
 * stack from each.
 */
import { describe, expect, it } from "@jest/globals";
import AddClubs from "@/app/(tabs)/admin/league/[leagueId]/add-clubs";
import ClubInvite from "@/app/(tabs)/admin/league/[leagueId]/club-invite";
import LeaguePage from "@/app/(tabs)/admin/league/[leagueId]/index";
import type { FakeWorld } from "../_helpers";
import { fill, itIsAccessibleLargest, newApi, press } from "../_support";
import { createFakeApi } from "../fake-api";
import { newClub, newLeague } from "../fake-api/start";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import { applyNav } from "../stack-sim";

const L = "1ea00000-0000-4000-8000-000000000051";
const C = "0a000000-0000-4000-8000-000000000051";
const ROOT = "/(tabs)/admin";
const PAGE = `${ROOT}/league/${L}`;
const ADD = `${PAGE}/add-clubs`;

const world = (orgCount = 0, members = [] as ReturnType<typeof newLeague>["members"]) => {
  const orgs = orgCount ? [newClub("0a000000-0000-4000-8000-000000000099", "Own club")] : [];
  return {
    me: { ...aliceMe, admin: { orgCount, leagueCount: 1, receivesUpdates: true } },
    admin: {
      orgs,
      activity: {},
      lookups: {},
      leagues: [newLeague(L, "River League", { members, memberOrgCount: members.length })],
    },
  } satisfies Partial<FakeWorld>;
};
const waitingClub = { id: C, name: "Comets", admin: { state: "none" as const, inviteeName: null } };
const sent = (api: ReturnType<typeof newApi>, path: RegExp) =>
  api.callsTo("POST", path).map((c) => c.body as { id: string; iRunIt?: boolean });

describe("[A4] adding clubs", () => {
  const open = (orgCount = 0, isNew = true) =>
    renderApp(<AddClubs />, {
      api: newApi(world(orgCount)),
      params: { leagueId: L, ...(isNew ? { new: "1" } : {}) },
    });

  it("needs a name and who runs it", async () => {
    const r = await open();
    await press(r, "add-club-save");
    expect(r.queryByTestId("add-club-name-error")).not.toBeNull();
    expect(r.queryByTestId("add-club-run-error")).not.toBeNull();
    expect(r.api.callsTo("POST", /\/clubs$/)).toHaveLength(0);
  });

  it("'I do' adds it, stays for the next one, with a new id for each", async () => {
    const r = await open();
    for (const name of ["Comets", "Jets"]) {
      await fill(r, "add-club-name", name);
      await press(r, "add-club-run-me");
      await press(r, "add-club-save");
    }
    const bodies = sent(r.api as ReturnType<typeof newApi>, /\/clubs$/);
    expect(bodies.map((b) => b.iRunIt)).toEqual([true, true]);
    expect(bodies[0]?.id).not.toBe(bodies[1]?.id);
    expect(r.router.calls).toHaveLength(0);
  });

  it("'Someone else' goes on to the invite, and Back from it returns here", async () => {
    const r = await open();
    await fill(r, "add-club-name", "Comets");
    await press(r, "add-club-run-other");
    await press(r, "add-club-save");
    const id = sent(r.api as ReturnType<typeof newApi>, /\/clubs$/)[0]?.id;
    expect(r.router.calls[0]).toMatchObject({ method: "push" });
    expect(r.router.calls[0]?.href).toContain("/club-invite");
    expect(r.router.calls[0]?.href).toContain(String(id));
    expect(r.queryByTestId(`league-club-invite-${id}`)).not.toBeNull();
  });

  it("a lost answer sends the same club id again", async () => {
    const api = newApi(world());
    api.fail("POST", /\/clubs$/, "network");
    const r = await renderApp(<AddClubs />, { api, params: { leagueId: L } });
    await fill(r, "add-club-name", "Comets");
    await press(r, "add-club-run-me");
    await press(r, "add-club-save");
    // it may have been added: who runs it can't be changed until an answer comes
    expect(r.byTestId("add-club-run-other").props.accessibilityState?.disabled).toBe(true);
    await press(r, "add-club-save");
    const bodies = sent(api, /\/clubs$/);
    expect(bodies).toHaveLength(2);
    expect(bodies[1]?.id).toBe(bodies[0]?.id);
  });

  it("the 51st club is refused in plain words", async () => {
    const api = newApi(world());
    api.fail("POST", /\/clubs$/, { status: 409, code: "club_limit" });
    const r = await renderApp(<AddClubs />, { api, params: { leagueId: L } });
    await fill(r, "add-club-name", "Comets");
    await press(r, "add-club-run-me");
    await press(r, "add-club-save");
    expect(r.queryByTestId("add-club-error")).not.toBeNull();
  });

  it("Done, one league and no club: back to the root, which is the league page", async () => {
    const r = await open(0);
    await press(r, "add-club-done");
    expect(applyNav([ROOT, ADD], r.router.calls)).toEqual([ROOT]);
  });

  it("Done, with a club of one's own, after starting the league: the league page takes its place", async () => {
    const r = await open(1);
    await press(r, "add-club-done");
    expect(applyNav([ROOT, ADD], r.router.calls)).toEqual([ROOT, PAGE]);
  });

  it("Done, opened from a pushed league page: back to that page", async () => {
    const r = await open(1, false);
    await press(r, "add-club-done");
    expect(applyNav([ROOT, PAGE, ADD], r.router.calls)).toEqual([ROOT, PAGE]);
  });
});

describe("[A4] the invite", () => {
  const open = (api: ReturnType<typeof newApi>) =>
    renderApp(<ClubInvite />, { api, params: { leagueId: L, orgId: C } });
  const send = async (r: Awaited<ReturnType<typeof open>>) => {
    await fill(r, "club-invite-name", "Dee Park");
    await fill(r, "club-invite-email", "dee@example.invalid");
    await press(r, "club-invite-send");
  };

  it("shares the link; Done goes back to where it was opened", async () => {
    const r = await open(newApi(world(0, [waitingClub])));
    await send(r);
    expect(r.queryByTestId("club-invite-ready")).not.toBeNull();
    await press(r, "club-invite-done");
    expect(applyNav([ROOT, ADD, `${PAGE}/club-invite`], r.router.calls)).toEqual([ROOT, ADD]);
  });

  it("a lost answer: trying again makes a fresh invite, so there is a link", async () => {
    const api = createFakeApi();
    api.seed(world(0, [{ ...waitingClub }]));
    const r = await open(api);
    // The invite is made, then the answer is lost.
    const real = api.handle.bind(api);
    let lose = true;
    globalThis.fetch = (async (input: unknown, init?: { method?: string }) => {
      const res = await real(input, init as never);
      if (lose && init?.method === "POST") {
        lose = false;
        throw new TypeError("Network request failed");
      }
      return res;
    }) as typeof fetch;
    await send(r);
    expect(r.queryByTestId("club-invite-ready")).toBeNull();
    await press(r, "club-invite-send");
    expect(r.queryByTestId("club-invite-ready")).not.toBeNull();
    const bodies = sent(api, /\/invite$/);
    expect(bodies).toHaveLength(3);
    expect(bodies[1]?.id).toBe(bodies[0]?.id);
    expect(bodies[2]?.id).not.toBe(bodies[0]?.id);
  });

  it("a club that already has an admin says so instead of nothing", async () => {
    const r = await open(newApi(world(0, [{ id: C, name: "Comets", admin: null } as never])));
    await send(r);
    expect(r.queryByTestId("club-invite-error")).not.toBeNull();
  });
});

describe("[A4] the league page", () => {
  const open = (permissions?: ["league.read"]) => {
    const w = world(0, [waitingClub]);
    const [league] = w.admin.leagues;
    if (permissions && league) league.permissions = permissions;
    return renderApp(<LeaguePage />, { api: newApi(w), params: { leagueId: L } });
  };

  it("offers Add a club and an invite beside a club with no admin", async () => {
    const r = await open();
    await press(r, "league-add-club");
    await press(r, `league-club-invite-${C}`);
    expect(r.router.hrefs()[0]).toContain("/add-clubs");
    expect(r.router.hrefs()[1]).toContain("/club-invite");
  });

  it("offers neither without the permission", async () => {
    const r = await open(["league.read"]);
    expect(r.queryByTestId("league-add-club")).toBeNull();
    expect(r.queryByTestId(`league-club-invite-${C}`)).toBeNull();
    expect(r.queryByTestId("approval-state")).toBeNull();
  });
});

itIsAccessibleLargest("[A4]", "add your clubs", (v) =>
  renderApp(<AddClubs />, {
    ...v,
    api: newApi(world(0, [waitingClub])),
    params: { leagueId: L, new: "1" },
  }),
);
itIsAccessibleLargest("[A4]", "invite who runs a club", (v) =>
  renderApp(<ClubInvite />, {
    ...v,
    api: newApi(world(0, [waitingClub])),
    params: { leagueId: L, orgId: C },
  }),
);
