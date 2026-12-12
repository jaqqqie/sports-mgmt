/**
 * 016 T005 [US1] [FR-001] [FR-003] [FR-004] [FR-005] [FR-006] [FR-007] [FR-008] Home's "Needs you" section (`@/app/(tabs)/home/index`, HomeScreen), through the fake API's
 * `GET /v1/family/needs-you` (`fake-api/needs-you.ts`; absent = `{ items: [] }`). Contract: specs/016-needs-you/contracts/api.md ("Wording", "Test ids", "Routes").
 * AS-1 (the confirm row: "Leo · Sam Ortega accepted the guardian invite", Review, spoken "Review Sam Ortega for Leo"), AS-2 (Review opens the confirm page over Family with withAnchor,
 * marks origin "home", Back focuses the button), AS-3 (the sign-up row, org under it, Sign up, spoken "Sign up Leo and Sofia for Spring 2028", date as "Jan 15, 2028"), AS-4 (Sign up opens
 * the sign-up page by its code), AS-5 (no close date), AS-6 / FR-004 (absent when empty and while the first read is out; heading + error box + Try again on failure; cached rows stay on a
 * failed refetch), AS-7 (the server's order is kept), AS-8 (a row names the children the server names; gone at the next refresh), FR-001 (order), FR-006 (read again on focus),
 * FR-008 (`expectAccessible`; the row's text is one element and its button another).
 * Ids (contracts "Test ids"): home-needs, home-needs-heading, home-needs-row-confirm-<inviteId>, home-needs-row-signup-<seasonId>, home-needs-action-confirm-<inviteId>,
 * home-needs-action-signup-<seasonId>; the error box's own ids `banner` / `banner-retry` (014).
 * Today is Saturday 2027-09-11 (`FAM`); the Needs you items are 009's example data (`NY` in fake-api/needs-you.ts: Spring 2028 closes 2028-01-15, so "Jan 15, 2028").
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent, within } from "@testing-library/react-native";
import { StyleSheet } from "react-native";
import Home from "@/app/(tabs)/home/index";
import { consumeOrigin } from "@/features/notices/origin";
import { allText, freezeToday, itIsAccessibleLargest, press, textOf } from "../_support";
import { expectAccessible } from "../a11y";
import { CH, roomRow } from "../fake-api/chat";
import { confirmItem, type NeedsYouFakeItem, NY, signUpItem } from "../fake-api/needs-you";
import { renderApp } from "../render";
import {
  expectTapTargets,
  FAM,
  famApi,
  famEvents,
  findAll,
  holdGets,
  labelOf,
  testIdsIn,
} from "../schedules-support";

freezeToday(FAM.today);

const PATH = "/v1/family/needs-you";
const needsApi = (items: NeedsYouFakeItem[], extra: Parameters<typeof famApi>[0] = {}) => {
  const api = famApi(extra);
  setNeeds(api, items);
  return api;
};
const setNeeds = (api: ReturnType<typeof famApi>, items: NeedsYouFakeItem[]) =>
  api.seed({ family: { events: famEvents(), needsYou: items } });
const open = (api: ReturnType<typeof famApi>, extra: Record<string, unknown> = {}) =>
  renderApp(<Home />, { api, ...extra });
const reads = (api: ReturnType<typeof famApi>) => api.callsTo("GET", PATH).length;

const CONFIRM_ROW = `home-needs-row-confirm-${NY.invite}`;
const CONFIRM_BTN = `home-needs-action-confirm-${NY.invite}`;
const SIGNUP_ROW = `home-needs-row-signup-${NY.spring}`;
const SIGNUP_BTN = `home-needs-action-signup-${NY.spring}`;
const SENTENCE_CONFIRM = "Leo · Sam Ortega accepted the guardian invite";
const SENTENCE_SIGNUP = "Leo and Sofia · Spring 2028 sign-up closes Jan 15, 2028";

describe("[US1 AS-1] [FR-007] an acceptance waiting for my confirmation", () => {
  it("one row: the sentence, a Review button, spoken 'Review Sam Ortega for Leo'", async () => {
    const r = await open(needsApi([confirmItem()]));
    expect(r.queryByTestId("home-needs")).not.toBeNull();
    expect(textOf(r.byTestId("home-needs-heading"))).toBe("Needs you");
    expect(textOf(r.byTestId(CONFIRM_ROW))).toContain(SENTENCE_CONFIRM);
    const button = r.byTestId(CONFIRM_BTN);
    expect(textOf(button)).toBe("Review");
    expect(labelOf(button)).toBe("Review Sam Ortega for Leo");
    expect(button.props.accessibilityRole).toBe("button");
    expect(r.view.queryAllByTestId(/^home-needs-row-/)).toHaveLength(1);
  });

  it("[AS-2] [FR-005] Review pushes the confirm page over Family (withAnchor), marks origin 'home' for the child; Back focuses the button", async () => {
    const r = await open(needsApi([confirmItem()]));
    await press(r, CONFIRM_BTN);
    const call = r.router.calls.at(-1);
    expect(call?.method).toBe("push");
    expect(call?.href).toBe(`/(tabs)/kids/${NY.leo}/confirm/${NY.invite}`);
    expect(call?.withAnchor).toBe(true);
    expect(consumeOrigin(NY.leo) as string | null).toBe("home");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(CONFIRM_BTN);
  });
});

describe("[US1 AS-3] [FR-007] an open sign-up", () => {
  it("one row for the season naming both children, 'closes Jan 15, 2028', the org under it, Sign up spoken 'Sign up Leo and Sofia for Spring 2028'", async () => {
    const r = await open(needsApi([signUpItem()]));
    const row = textOf(r.byTestId(SIGNUP_ROW));
    expect(row).toContain(SENTENCE_SIGNUP);
    expect(row).toContain("Boerne Youth Chargers");
    expect(row.indexOf(SENTENCE_SIGNUP)).toBeLessThan(row.indexOf("Boerne Youth Chargers"));
    const button = r.byTestId(SIGNUP_BTN);
    expect(textOf(button)).toBe("Sign up");
    expect(labelOf(button)).toBe("Sign up Leo and Sofia for Spring 2028");
  });

  it("[AS-8] the row names the children the server names: Sofia only once Leo is registered", async () => {
    const api = needsApi([signUpItem()]);
    const r = await open(api);
    setNeeds(api, [signUpItem({ children: [{ id: NY.sofia, name: "Sofia" }] })]);
    await r.nav.refocus();
    await r.settle();
    const row = textOf(r.byTestId(SIGNUP_ROW));
    expect(row).toContain("Sofia · Spring 2028 sign-up closes Jan 15, 2028");
    expect(row).not.toContain("Leo");
    expect(labelOf(r.byTestId(SIGNUP_BTN))).toBe("Sign up Sofia for Spring 2028");
  });

  it("[AS-8] the row is gone at the next refresh once nothing is left", async () => {
    const api = needsApi([signUpItem()]);
    const r = await open(api);
    expect(r.queryByTestId(SIGNUP_ROW)).not.toBeNull();
    setNeeds(api, []);
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(SIGNUP_ROW)).toBeNull();
    expect(r.queryByTestId("home-needs")).toBeNull();
    expect(r.queryByTestId("home-needs-heading")).toBeNull();
  });

  it("[AS-4] [FR-005] Sign up pushes the sign-up page by its link code (withAnchor), marks origin 'home' for the code; Back focuses the button", async () => {
    const r = await open(needsApi([signUpItem()]));
    await press(r, SIGNUP_BTN);
    const call = r.router.calls.at(-1);
    expect(call?.method).toBe("push");
    expect(call?.href).toBe(`/(tabs)/kids/sign-up?c=${NY.code}`);
    expect(call?.withAnchor).toBe(true);
    expect(consumeOrigin(NY.code) as string | null).toBe("home");
    await r.nav.refocus();
    expect(r.focus.testID()).toBe(SIGNUP_BTN);
  });

  it("[AS-5] no close date: '… · Spring 2028 sign-up is open'", async () => {
    const r = await open(needsApi([signUpItem({ closeDate: null })]));
    const row = textOf(r.byTestId(SIGNUP_ROW));
    expect(row).toContain("Leo and Sofia · Spring 2028 sign-up is open");
    expect(row).not.toContain("closes");
  });
});

describe("[US1 AS-7] the server's order is kept", () => {
  it("confirmations first, then sign-ups, each in the order sent (not re-sorted by date or name)", async () => {
    const items = [
      confirmItem({ inviteId: NY.invite2, acceptedAt: "2027-12-08T09:00:00.000Z" }),
      confirmItem({ acceptedAt: "2027-12-10T15:00:00.000Z" }),
      // the later close date is sent first: a client that sorted by close date would swap these
      signUpItem({
        seasonId: NY.summer,
        seasonName: "Summer 2028",
        closeDate: "2028-04-01",
        code: NY.codeSummer,
      }),
      signUpItem({ closeDate: "2028-01-15" }),
      signUpItem({
        seasonId: NY.open,
        seasonName: "Fall 2028",
        closeDate: null,
        code: NY.codeOpen,
      }),
    ];
    const r = await open(needsApi(items));
    const rows = testIdsIn(r.byTestId("home-needs")).filter((i) => i.startsWith("home-needs-row-"));
    expect(rows).toEqual([
      `home-needs-row-confirm-${NY.invite2}`,
      `home-needs-row-confirm-${NY.invite}`,
      `home-needs-row-signup-${NY.summer}`,
      `home-needs-row-signup-${NY.spring}`,
      `home-needs-row-signup-${NY.open}`,
    ]);
  });
});

describe("[FR-001] the parts come in order: header, banner, Needs you, Next up, Chat", () => {
  it("Needs you sits between the banner and Next up", async () => {
    const api = needsApi([confirmItem(), signUpItem()], {
      badge: { showTab: true, unread: 0, mention: false },
      rooms: [roomRow({ teamId: CH.navy, teamName: "Hawks 10U", unread: 0 })],
    });
    const r = await open(api);
    const ids = testIdsIn(r.view.container);
    const at = (id: string) => ids.indexOf(id);
    for (const id of ["home-title", "home-banner", "home-needs", "home-next", "home-chat"])
      expect(at(id)).toBeGreaterThan(-1);
    expect(at("home-title")).toBeLessThan(at("home-banner"));
    expect(at("home-banner")).toBeLessThan(at("home-needs"));
    expect(at("home-needs")).toBeLessThan(at("home-next"));
    expect(at("home-next")).toBeLessThan(at("home-chat"));
    expect(at("home-needs-heading")).toBeLessThan(at(CONFIRM_ROW));
  });
});

describe("[US1 AS-6] [FR-004] nothing needs me, and the read is out or failed", () => {
  it("no items: no section, no heading, no empty box", async () => {
    const r = await open(needsApi([]));
    expect(r.queryByTestId("home-needs")).toBeNull();
    expect(r.queryByTestId("home-needs-heading")).toBeNull();
    expect(allText(r)).not.toContain("Needs you");
    expect(r.view.queryAllByTestId(/^home-needs/)).toHaveLength(0);
  });

  it("the default fake API (no Needs you world at all) leaves the section out", async () => {
    const r = await open(famApi());
    expect(r.view.queryAllByTestId(/^home-needs/)).toHaveLength(0);
  });

  it("while the first read is out: no heading, no placeholder; the rows come when it answers", async () => {
    const api = needsApi([confirmItem()]);
    const held = holdGets(api, /^\/v1\/family\/needs-you$/);
    const r = await open(api);
    expect(r.view.queryAllByTestId(/^home-needs/)).toHaveLength(0);
    expect(allText(r)).not.toContain("Needs you");
    expect(r.queryByTestId("home-title")).not.toBeNull();
    held.release();
    await r.settle();
    expect(r.queryByTestId(CONFIRM_ROW)).not.toBeNull();
  });

  it("a failed read: the heading and the error box with Try again in its place; Home's other parts still show", async () => {
    const api = needsApi([confirmItem()]);
    api.fail("GET", PATH, { status: 500, code: "internal" }, Infinity);
    const r = await open(api);
    const section = within(r.byTestId("home-needs"));
    expect(textOf(r.byTestId("home-needs-heading"))).toBe("Needs you");
    expect(section.queryByTestId("banner")).not.toBeNull();
    expect(section.queryByTestId("banner-retry")).not.toBeNull();
    expect(r.queryByTestId(CONFIRM_ROW)).toBeNull();
    expect(r.queryByTestId(`home-card-${famEvents()[1]?.id}`)).not.toBeNull();
  });

  it("Try again reads again and the rows appear", async () => {
    const api = needsApi([confirmItem()]);
    api.fail("GET", PATH, { status: 500, code: "internal" }, 2);
    const r = await open(api);
    await userEvent.press(within(r.byTestId("home-needs")).getByTestId("banner-retry"));
    await r.settle();
    expect(r.queryByTestId(CONFIRM_ROW)).not.toBeNull();
    expect(within(r.byTestId("home-needs")).queryByTestId("banner")).toBeNull();
  });

  it("a failed refetch keeps the rows it has, with the error box beside them", async () => {
    const api = needsApi([confirmItem()]);
    const r = await open(api);
    expect(r.queryByTestId(CONFIRM_ROW)).not.toBeNull();
    api.fail("GET", PATH, { status: 500, code: "internal" }, Infinity);
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(CONFIRM_ROW)).not.toBeNull();
    expect(within(r.byTestId("home-needs")).queryByTestId("banner-retry")).not.toBeNull();
  });
});

describe("[FR-006] read again whenever Home comes back into view", () => {
  it("coming back to Home asks again, and a new item shows", async () => {
    const api = needsApi([]);
    const r = await open(api);
    const before = reads(api);
    expect(r.queryByTestId("home-needs")).toBeNull();
    setNeeds(api, [confirmItem()]);
    await r.nav.refocus();
    await r.settle();
    expect(reads(api)).toBeGreaterThan(before);
    expect(r.queryByTestId(CONFIRM_ROW)).not.toBeNull();
  });
});

describe("[FR-008] accessibility", () => {
  const both = () => needsApi([confirmItem(), signUpItem()]);
  /** Renders, and checks the row is there: an absent section would pass `expectAccessible` too. */
  const withRow = async (
    api: ReturnType<typeof famApi>,
    id: string,
    v: Record<string, unknown>,
  ) => {
    const r = await open(api, v);
    expect(r.queryByTestId(id)).not.toBeNull();
    return r;
  };
  itIsAccessibleLargest("[FR-008] [US1]", "Home with both Needs you rows", async (v) => {
    const r = await withRow(both(), SIGNUP_ROW, v);
    expect(r.queryByTestId(CONFIRM_ROW)).not.toBeNull();
    return r;
  });
  itIsAccessibleLargest("[FR-008] [US1 AS-5]", "Home, an open sign-up with no close date", (v) =>
    withRow(
      needsApi([signUpItem({ closeDate: null, children: [{ id: NY.leo, name: "Leo" }] })]),
      SIGNUP_ROW,
      v,
    ),
  );

  it("[FR-008] a failed Needs you read passes expectAccessible", async () => {
    const api = needsApi([confirmItem()]);
    api.fail("GET", PATH, { status: 500, code: "internal" }, Infinity);
    const r = await open(api);
    expect(r.queryByTestId("home-needs-heading")).not.toBeNull();
    await expectAccessible(r);
  });

  it("[FR-008] a row's text is one accessible element and its button another; the row itself is no button", async () => {
    const r = await open(both());
    for (const [row, sentence] of [
      [CONFIRM_ROW, SENTENCE_CONFIRM],
      [SIGNUP_ROW, SENTENCE_SIGNUP],
    ] as const) {
      const node = r.byTestId(row);
      expect(node.props.accessibilityRole).not.toBe("button");
      const texts = findAll(
        node,
        (n) => n.props?.accessible === true && n.props?.accessibilityRole !== "button",
      );
      expect(texts.length).toBeGreaterThan(0);
      expect(texts.map((n) => labelOf(n)).join(" | ")).toContain(sentence);
    }
    const org = findAll(
      r.byTestId(SIGNUP_ROW),
      (n) => n.props?.accessible === true && n.props?.accessibilityRole !== "button",
    );
    expect(org.map((n) => labelOf(n)).join(" ")).toContain("Boerne Youth Chargers");
    expectTapTargets(r, CONFIRM_BTN, SIGNUP_BTN);
  });
});

describe("[016 Edge: Large text] the button sits beside the text, and goes under it from font scale 1.3 (014's Row rule)", () => {
  const direction = (r: Awaited<ReturnType<typeof open>>) =>
    (StyleSheet.flatten(r.byTestId(SIGNUP_ROW).props.style as never) as { flexDirection?: string })
      .flexDirection;
  it("below 1.3: a row (button beside the text)", async () => {
    const r = await open(needsApi([signUpItem()]), { fontScale: 1.29 });
    expect(direction(r)).toBe("row");
  });
  it("at 1.3: a column (button under the text)", async () => {
    const r = await open(needsApi([signUpItem()]), { fontScale: 1.3 });
    expect(direction(r)).not.toBe("row");
  });
});
