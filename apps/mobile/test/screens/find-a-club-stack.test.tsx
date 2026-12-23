/** 046 A2, A7 with `stack-sim.ts`: the entry points, Back from sign-up, and what signing up leaves in the stack. */
import { describe, expect, it } from "@jest/globals";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import ClubRoute from "@/app/(tabs)/kids/clubs/[orgId]";
import Find from "@/app/(tabs)/kids/find";
import Kids from "@/app/(tabs)/kids/index";
import { fill, press } from "../_support";
import { afterTyping, CLUB_ID, clubPage, clubsApi046, SEASON_ID, summary } from "../clubs-support";
import type { FakeApiImpl } from "../fake-api";
import { signUpItem } from "../fake-api/needs-you";
import { CODE, REG, registrationApi } from "../fake-api/registrations";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";
import { type Flow, linkApi, open, toCheck } from "../sign-up-support";
import { applyNav, routeName } from "../stack-sim";

const KIDS = "/(tabs)/kids";
const FIND = `${KIDS}/find`;
const CLUB = `${KIDS}/clubs/${CLUB_ID}`;
const SIGNUP = `${KIDS}/sign-up?c=${CODE}`;
const BACK = { method: "back", href: null } as const;
const calls = (r: Flow) => [...r.router.calls];

describe("[A2] search, club, sign-up", () => {
  it("Back returns to the club, then to search", async () => {
    const api = clubsApi046({
      search: { bo: { items: [summary()], more: false } },
      orgs: { [CLUB_ID]: clubPage() },
    });
    const search = await renderApp(<Find />, { api });
    await fill(search, "find-input", "bo");
    await afterTyping(search);
    await press(search, `club-row-${CLUB_ID}`);
    let stack = applyNav([KIDS, FIND], calls(search));
    // The search page stays mounted under the club, its words with it: nothing replaced it.
    expect(stack).toEqual([KIDS, FIND, CLUB]);
    expect(search.byTestId("find-input").props.value).toBe("bo");

    const club = await renderApp(<ClubRoute />, { api, params: { orgId: CLUB_ID } });
    await press(club, `club-signup-${SEASON_ID}`);
    stack = applyNav(stack, calls(club));
    expect(stack).toHaveLength(4);
    expect(applyNav(stack, [BACK])).toEqual([KIDS, FIND, CLUB]);
    expect(applyNav(stack, [BACK, BACK])).toEqual([KIDS, FIND]);
  });

  it("signing up clears the search and club pages: the child's page over Family", async () => {
    const r = await open(linkApi({ fee: null }));
    await toCheck(r);
    await press(r, "register-submit");
    const stack = applyNav([KIDS, FIND, CLUB, SIGNUP], calls(r));
    expect(stack.map(routeName)).toEqual([KIDS, `${KIDS}/[]`]);
  });
});

describe("[A7] the entry points", () => {
  it("the Family tab", async () => {
    const r = await renderApp(<Kids />, { api: clubsApi046({}) });
    await press(r, "kids-find");
    expect(r.router.lastHref()).toBe(FIND);
  });

  it.each(["invalid", "closed", "not_open"])("a %s sign-up link", async (state) => {
    const link =
      state === "invalid"
        ? { state }
        : { state, seasonName: "Fall 2027", orgName: "Boerne Chargers" };
    const api = linkApi();
    const impl = api as unknown as FakeApiImpl;
    const handle = impl.handle.bind(impl);
    impl.handle = async (input, init) =>
      String(input).endsWith("/registration-links/lookup")
        ? ({ ok: true, status: 200, json: async () => link } as never)
        : handle(input, init);
    const r = await open(api);
    await press(r, "signup-find");
    const stack = applyNav([KIDS, SIGNUP], calls(r));
    expect(stack).toEqual([KIDS, FIND]);
    // Reached from a club page already over the search: back to that search, never a second one.
    expect(applyNav([KIDS, FIND, CLUB, SIGNUP], calls(r))).toEqual([KIDS, FIND]);
  });

  it("an open sign-up link offers no search button", async () => {
    const r = await open();
    expect(r.queryByTestId("signup-find")).toBeNull();
  });

  const childPage = async (rows: { registered?: boolean; offered?: boolean } = {}) => {
    const item = {
      id: REG.regLeo,
      seasonName: "Fall 2027",
      orgName: "Boerne Chargers",
      division: null,
      registeredBy: { name: "Priya Ortega", isMe: false },
      registeredAt: "2027-06-01T15:00:00.000Z",
      seasonStartDate: "2027-08-03",
      can: { withdraw: true },
      fee: null,
      team: null,
    };
    const api = registrationApi(
      { me: aliceMe, children: [c1AsAlice()], activity: { [ID.c1]: [] } },
      { childItems: { [ID.c1]: rows.registered ? [item] : [] } },
    );
    if (rows.offered)
      api.seed({
        family: {
          events: [],
          needsYou: [signUpItem({ children: [{ id: ID.c1, name: "Sam" }] })],
        },
      });
    return renderApp(<ChildProfile />, { api, params: { childId: ID.c1 } });
  };

  it("a child's page with no sign-ups and none offered", async () => {
    const r = await childPage();
    await press(r, "child-seasons-find");
    expect(r.router.lastHref()).toBe(FIND);
  });

  it.each([
    ["a sign-up is offered for the child", { offered: true }],
    ["the child is signed up", { registered: true }],
  ])("not when %s", async (_name, rows) => {
    const r = await childPage(rows);
    expect(r.queryByTestId("child-seasons-card")).not.toBeNull();
    expect(r.queryByTestId("child-seasons-find")).toBeNull();
  });
});
