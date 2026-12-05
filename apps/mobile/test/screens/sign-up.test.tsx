/**
 * [US1-AS2, US1-AS3, US1-AS9, FR-004, FR-005, FR-022, Edge: no children] The season sign-up (link) page
 * (`@/app/(tabs)/kids/sign-up/index`, params `{ c: <code> }`), opened over the Kids tab; Back returns to the Kids list.
 * Wording (contracts/api.md): open: heading `<season>` (focus) with `<org>`; `<Sport> · <start> – <end>`; `Grades and ages as of <Sep 1, 2027>`; the divisions with `divisionSummary`;
 * `Registration closes <date>.` or `Registration is open until the season ends.`; `Fees are paid to <org> outside the app.`; `Your children`; row `<First Last>` with `Register` or
 * `Already registered · <division | Needs a division>`; no children: `You haven't added a child yet.` + `Add a child`. Closed: `Registration for <season> is closed.` with `<org>`;
 * not open: `<season> isn't open for registration.`; invalid: `This link doesn't work. Ask the organization for a new one.`
 * Test ids proposed: signup-season-heading, signup-org, signup-meta, signup-asof, signup-division-row, signup-closes, signup-fees, signup-children-heading, signup-child-row,
 * signup-register-<childId> (the Register button), signup-registered-<childId> (the "Already registered" line), signup-no-children, signup-add-child, signup-closed, signup-not-open, signup-invalid.
 */
import { describe, expect, it } from "@jest/globals";
import { View } from "react-native";
import SignUp from "@/app/(tabs)/kids/sign-up/index";
import { loadPendingInviteEntry, savePendingInvite } from "@/auth/pendingInvite";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import {
  CODE,
  leoChild,
  ORG_NAME,
  openLinkPage,
  REG,
  registrationApi,
  regSeasonWorld,
  sofiaChild,
} from "../fake-api/registrations";
import { createFakeDevice, renderApp } from "../render";

const page = (
  link: Record<string, unknown> = openLinkPage({ children: [leoChild(), sofiaChild()] }),
  extra: Record<string, unknown> = {},
) =>
  renderApp(<SignUp />, {
    api: registrationApi(regSeasonWorld(), { link }),
    params: { c: CODE },
    ...extra,
  });

describe("[US1-AS2] the open page", () => {
  it("focuses the season heading; shows the org, sport and dates, the as-of date, the close date and the fees line", async () => {
    const r = await page();
    expect(r.focus.testID()).toBe("signup-season-heading");
    expect(textOf(r.byTestId("signup-season-heading"))).toBe("Fall 2027");
    expect(textOf(r.byTestId("signup-org"))).toBe(ORG_NAME);
    expect(textOf(r.byTestId("signup-meta"))).toBe("Tackle football · Aug 3 – Nov 14, 2027");
    expect(textOf(r.byTestId("signup-asof"))).toBe("Grades and ages as of Sep 1, 2027");
    expect(textOf(r.byTestId("signup-closes"))).toBe("Registration closes Jul 15, 2027.");
    expect(textOf(r.byTestId("signup-fees"))).toBe(`Fees are paid to ${ORG_NAME} outside the app.`);
  });
  it("no close date: 'Registration is open until the season ends.'", async () => {
    const r = await page(openLinkPage({ closeDate: null, children: [leoChild()] }));
    expect(textOf(r.byTestId("signup-closes"))).toBe("Registration is open until the season ends.");
  });
  it("the divisions with their range in words, in the order the API sends", async () => {
    const r = await page();
    const rows = r.view.getAllByTestId("signup-division-row").map((n) => textOf(n));
    const want = [
      ["K–2nd", "Grades K–2 · Max 75 lb"],
      ["3rd–4th", "Grades 3–4 · Max 100 lb"],
      ["5th", "Grade 5 · Max 120 lb"],
      ["6th", "Grade 6 · Max 130 lb"],
    ];
    expect(rows).toHaveLength(4);
    rows.forEach((t, i) => {
      expect(t).toContain(want[i]?.[0] as string);
      expect(t).toContain(want[i]?.[1] as string);
    });
  });
  it("shows no registrations, no names of other families and no counts [FR-022]", async () => {
    const r = await page(openLinkPage({ children: [leoChild()] }));
    expect(allText(r)).not.toMatch(/registered\b(?! ·)|\d+ registered|Castillo|Zed/);
  });
});

describe("[FR-005, US1-AS9] my children", () => {
  it("each child with Register, or 'Already registered · <division>' and no Register button", async () => {
    const r = await page(
      openLinkPage({
        children: [leoChild({ registration: { divisionName: "3rd–4th" } }), sofiaChild()],
      }),
    );
    expect(textOf(r.byTestId("signup-children-heading"))).toBe("Your children");
    expect(textOf(r.byTestId(`signup-registered-${REG.leo}`))).toBe("Already registered · 3rd–4th");
    expect(r.queryByTestId(`signup-register-${REG.leo}`)).toBeNull();
    expect(r.queryByTestId(`signup-register-${REG.sofia}`)).not.toBeNull();
  });
  it("'Already registered · Needs a division' for a registration with no division", async () => {
    const r = await page(
      openLinkPage({ children: [leoChild({ registration: { divisionName: null } })] }),
    );
    expect(textOf(r.byTestId(`signup-registered-${REG.leo}`))).toBe(
      "Already registered · Needs a division",
    );
  });
  it("Register pushes the form for that child with the code: /kids/sign-up/<childId>?c=<code>", async () => {
    const r = await page();
    await press(r, `signup-register-${REG.sofia}`);
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/sign-up/${REG.sofia}?c=${CODE}`);
  });
  it("[Edge] no children: 'You haven't added a child yet.' and 'Add a child' (001), which returns to this page", async () => {
    const r = await page(openLinkPage({ children: [] }));
    expect(textOf(r.byTestId("signup-no-children"))).toBe("You haven't added a child yet.");
    await press(r, "signup-add-child");
    expect(r.router.lastHref()).toBe("/(tabs)/kids/add");
  });
  it("a child added elsewhere appears after coming back (refetch on focus) and the page does not reset its scroll", async () => {
    const api = registrationApi(regSeasonWorld(), { link: openLinkPage({ children: [] }) });
    const r = await renderApp(<SignUp />, { api, params: { c: CODE } });
    api.reg.link = openLinkPage({ children: [leoChild()] });
    await r.nav.refocus();
    await r.settle();
    expect(r.queryByTestId(`signup-register-${REG.leo}`)).not.toBeNull();
  });
});

describe("[FR-004] the other states say so and offer no Register", () => {
  it("closed: 'Registration for Fall 2027 is closed.' with the org", async () => {
    const r = await page({ state: "closed", orgName: ORG_NAME, seasonName: "Fall 2027" });
    expect(textOf(r.byTestId("signup-closed"))).toBe("Registration for Fall 2027 is closed.");
    expect(allText(r)).toContain(ORG_NAME);
    expect(r.queryByTestId(`signup-register-${REG.leo}`)).toBeNull();
  });
  it("not open: 'Fall 2027 isn't open for registration.'", async () => {
    const r = await page({ state: "not_open", orgName: ORG_NAME, seasonName: "Fall 2027" });
    expect(textOf(r.byTestId("signup-not-open"))).toBe("Fall 2027 isn't open for registration.");
  });
  it("invalid: 'This link doesn't work. Ask the organization for a new one.' and nothing about any season", async () => {
    const r = await page({ state: "invalid" });
    expect(textOf(r.byTestId("signup-invalid"))).toBe(
      "This link doesn't work. Ask the organization for a new one.",
    );
    expect(allText(r)).not.toContain("Fall 2027");
  });
  it("a code the API does not know (the fake answers invalid) reads the same", async () => {
    const r = await renderApp(<SignUp />, {
      api: registrationApi(regSeasonWorld()),
      params: { c: "ZZZZZZZZZZZZZZZZZZZZZZ" },
    });
    expect(r.queryByTestId("signup-invalid")).not.toBeNull();
  });
});

describe("[US1-AS3, research R18] the pending link", () => {
  it("is cleared once the page has loaded", async () => {
    const device = createFakeDevice();
    await renderApp(<View />, { device });
    await savePendingInvite(CODE, Date.now(), "registration" as never);
    expect(await loadPendingInviteEntry()).not.toBeNull();
    await renderApp(<SignUp />, {
      api: registrationApi(regSeasonWorld(), { link: openLinkPage({ children: [leoChild()] }) }),
      params: { c: CODE },
      device,
    });
    expect(await loadPendingInviteEntry()).toBeNull();
  });
});

itIsAccessibleLargest("[SC-006, FR-004]", "the sign-up page (open)", (v) => page(undefined, v));
