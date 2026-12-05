/**
 * [US1-AS4, US1-AS4a, US1-AS5, US1-AS6, FR-006, FR-007, FR-008, SC-003, SC-001] The register form
 * (`@/app/(tabs)/kids/sign-up/[childId]`, params `{ childId, c: <code> }`), read from the same cached link query as the page.
 * Wording (contracts/api.md): heading `Register <child>`; grade field `<child>’s grade in the <2027–28 school year>` with the 15 choices; divisions each `<name>` + summary + `Recommended`
 * badge; last choice `Not sure: let <org> choose`; no fit: `<gradeLine> isn't in any <season> division.`; off-range pick: `<division> is for <rangeLabel lower-cased>. <org> may move <child>.`;
 * always `<org> can move <child> if needed.`; the sharing lines (`@sm/domain` sharingLines); button `Register <child>`; refusals: `<child> is already registered for <season>.`,
 * `Registration for <season> closed while you were filling this in.`
 * After Register: markSaved, `dismissTo("/(tabs)/kids")` then `push` the child page with `registered=<id>` (plan "Flows").
 * Test ids proposed: register-heading, register-grade (focus), register-grade-<value> (the 15 choices), register-division-<id|none>, register-recommended-<id>, register-fit-note,
 * register-move-note, register-offrange-note, register-sharing-line, register-submit, register-error, discard-dialog, discard-confirm, discard-cancel.
 */
import { describe, expect, it } from "@jest/globals";
import Form from "@/app/(tabs)/kids/sign-up/[childId]";
import { allText, itIsAccessibleLargest, press, textOf } from "../_support";
import {
  CODE,
  DIVS,
  leoChild,
  ORG_NAME,
  openLinkPage,
  REG,
  registrationApi,
  regSeasonWorld,
  sofiaChild,
  WORDING,
} from "../fake-api/registrations";
import { renderApp } from "../render";
import { testIdOrder } from "../seasons-support";

const NONE = "register-division-none";
const div = (i: number) => `register-division-${DIVS[i]?.id}`;
const form = (
  childId: string = REG.leo,
  link = openLinkPage({ children: [leoChild(), sofiaChild({ ageOnAsOf: 4 })] }),
  extra = {},
) =>
  renderApp(<Form />, {
    api: registrationApi(regSeasonWorld(), { link }),
    params: { childId, c: CODE },
    ...extra,
  });
const selected = (r: Awaited<ReturnType<typeof form>>, id: string) =>
  r.byTestId(id).props.accessibilityState?.selected === true;

describe("[US1-AS4, FR-006] the form for Leo", () => {
  it("focuses the grade field; heading 'Register Leo'; the grade question names the school year", async () => {
    const r = await form();
    expect(r.focus.testID()).toBe("register-grade");
    expect(textOf(r.byTestId("register-heading"))).toBe("Register Leo");
    expect(textOf(r.byTestId("register-grade"))).toContain(
      "Leo’s grade in the 2027–28 school year",
    );
  });
  it("offers the 15 grades: Pre-K, K, 1st .. 12th, Not in school", async () => {
    const r = await form();
    for (const g of ["pre_k", "k", "1", "2", "3", "12", "not_in_school"])
      expect(r.queryByTestId(`register-grade-${g}`)).not.toBeNull();
  });
  it("picking 3rd: every division is listed with its range and weight limit; 3rd–4th is Recommended and selected; the list ends with 'Not sure: let <org> choose'", async () => {
    const r = await form();
    await press(r, "register-grade-3");
    for (let i = 0; i < 4; i++) expect(r.queryByTestId(div(i))).not.toBeNull();
    expect(textOf(r.byTestId(div(1)))).toContain("Grades 3–4 · Max 100 lb");
    expect(r.queryByTestId(`register-recommended-${DIVS[1].id}`)).not.toBeNull();
    for (const i of [0, 2, 3])
      expect(r.queryByTestId(`register-recommended-${DIVS[i]?.id}`)).toBeNull();
    expect(selected(r, div(1))).toBe(true);
    expect(textOf(r.byTestId(NONE))).toBe(`Not sure: let ${ORG_NAME} choose`);
    expect(textOf(r.byTestId("register-move-note"))).toBe(`${ORG_NAME} can move Leo if needed.`);
  });
  it("[US1-AS4a] choosing 5th instead: 'Grade 5' note, still allowed; Register sends divisionId = 5th", async () => {
    const api = registrationApi(regSeasonWorld(), {
      link: openLinkPage({ children: [leoChild()] }),
    });
    const r = await renderApp(<Form />, { api, params: { childId: REG.leo, c: CODE } });
    await press(r, "register-grade-3");
    await press(r, div(2));
    expect(textOf(r.byTestId("register-offrange-note"))).toBe(
      `5th is for grade 5. ${ORG_NAME} may move Leo.`,
    );
    await press(r, "register-submit");
    expect(api.reg.requests.at(-1)?.body).toMatchObject({
      childId: REG.leo,
      grade: "3",
      divisionId: DIVS[2].id,
    });
  });
});

describe("[SC-003, FR-006] preselection", () => {
  it("Sofia (5th): 5th Recommended and selected", async () => {
    const r = await form(REG.sofia);
    await press(r, "register-grade-5");
    expect(selected(r, div(2))).toBe(true);
    expect(selected(r, NONE)).toBe(false);
  });
  it("Mia (7th): nothing Recommended, 'let the org choose' selected, and the no-fit line 'Grade 7 isn't in any Fall 2027 division.'", async () => {
    const link = openLinkPage({
      children: [leoChild({ id: REG.mia, firstName: "Mia", lastName: "Castillo", ageOnAsOf: 12 })],
    });
    const r = await form(REG.mia, link);
    await press(r, "register-grade-7");
    expect(textOf(r.byTestId("register-fit-note"))).toBe(
      "Grade 7 isn't in any Fall 2027 division.",
    );
    for (let i = 0; i < 4; i++)
      expect(r.queryByTestId(`register-recommended-${DIVS[i]?.id}`)).toBeNull();
    expect(selected(r, NONE)).toBe(true);
  });
  it("a pre-K child: the same as Mia ('Pre-K isn't in any Fall 2027 division.')", async () => {
    const r = await form(REG.sofia);
    await press(r, "register-grade-pre_k");
    expect(textOf(r.byTestId("register-fit-note"))).toBe("Pre-K isn't in any Fall 2027 division.");
    expect(selected(r, NONE)).toBe(true);
  });
  it("[Edge: Two divisions fit] an age division and a grade division both cover Leo: both Recommended, none selected", async () => {
    const withAge = {
      id: "d1000000-0000-4000-8000-0000000000a9",
      name: "8U–9U",
      basis: "age",
      rangeFrom: 8,
      rangeTo: 9,
      weightLimitLb: null,
    };
    const link = openLinkPage({
      divisions: [...DIVS.map((d) => ({ ...d })), withAge],
      children: [leoChild({ ageOnAsOf: 9 })],
    });
    const r = await form(REG.leo, link);
    await press(r, "register-grade-3");
    expect(r.queryByTestId(`register-recommended-${DIVS[1].id}`)).not.toBeNull();
    expect(r.queryByTestId(`register-recommended-${withAge.id}`)).not.toBeNull();
    expect(selected(r, div(1))).toBe(false);
    expect(selected(r, `register-division-${withAge.id}`)).toBe(false);
    expect(selected(r, NONE)).toBe(false);
  });
});

describe("[US1-AS5, FR-007] exactly what the org will see, before Register", () => {
  it("names the child and each guardian ('You (Priya Ortega), Sam Ortega') and says nothing else is shared", async () => {
    const r = await form();
    const lines = r.view.getAllByTestId("register-sharing-line").map((n) => textOf(n));
    expect(lines).toEqual([
      `${ORG_NAME} will see:`,
      "Leo’s name, birth date and grade",
      "The name, phone and email of You (Priya Ortega) and Sam Ortega",
      "Nothing else on Leo’s profile is shared.",
    ]);
  });
  it("the sharing lines come before the Register button", async () => {
    const r = await form();
    const order = testIdOrder(r);
    expect(order.lastIndexOf("register-sharing-line")).toBeLessThan(
      order.indexOf("register-submit"),
    );
  });
});

describe("[US1-AS6, FR-008, ADR 0014] Register", () => {
  it("sends the id made when the form opened, the code, the child, the grade, the division and the wording version", async () => {
    const api = registrationApi(regSeasonWorld(), {
      link: openLinkPage({ children: [leoChild()] }),
    });
    const r = await renderApp(<Form />, { api, params: { childId: REG.leo, c: CODE } });
    await press(r, "register-grade-3");
    await press(r, "register-submit");
    const body = api.reg.requests.find((q) => q.path === "POST /v1/registrations")?.body as Record<
      string,
      unknown
    >;
    expect(body).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      code: CODE,
      childId: REG.leo,
      grade: "3",
      divisionId: DIVS[1].id,
      sharingWordingVersion: WORDING,
    });
  });
  it("'let the org choose' sends divisionId null", async () => {
    const api = registrationApi(regSeasonWorld(), {
      link: openLinkPage({ children: [leoChild()] }),
    });
    const r = await renderApp(<Form />, { api, params: { childId: REG.leo, c: CODE } });
    await press(r, "register-grade-3");
    await press(r, NONE);
    await press(r, "register-submit");
    expect(
      ((api.reg.requests.at(-1)?.body ?? {}) as { divisionId: unknown }).divisionId,
    ).toBeNull();
  });
  it("a retry after a lost answer sends the SAME id (never a second registration)", async () => {
    const api = registrationApi(regSeasonWorld(), {
      link: openLinkPage({ children: [leoChild()] }),
    });
    const r = await renderApp(<Form />, { api, params: { childId: REG.leo, c: CODE } });
    await press(r, "register-grade-3");
    api.fail("POST", "/v1/registrations", "network");
    await press(r, "register-submit");
    await press(r, "register-submit");
    const ids = api.reg.requests
      .filter((q) => q.path === "POST /v1/registrations")
      .map((q) => (q.body as { id: string }).id);
    expect(new Set(ids).size).toBe(1);
  });
  it("on success the form and the link page are replaced by the child's page: dismissTo the Kids list, then push the child with registered=<id>", async () => {
    const api = registrationApi(regSeasonWorld(), {
      link: openLinkPage({ children: [leoChild()] }),
    });
    const r = await renderApp(<Form />, { api, params: { childId: REG.leo, c: CODE } });
    await press(r, "register-grade-3");
    await press(r, "register-submit");
    const id = ((api.reg.requests.at(-1)?.body ?? {}) as { id: string }).id;
    expect(r.router.calls.slice(-2).map((c) => [c.method, c.href])).toEqual([
      ["dismissTo", "/(tabs)/kids"],
      ["push", `/(tabs)/kids/${REG.leo}?registered=${id}`],
    ]);
  });
  it("Register stays disabled until a grade is picked", async () => {
    const r = await form();
    expect(r.byTestId("register-submit").props.accessibilityState?.disabled).toBe(true);
  });
});

describe("[Edge, FR-008] refusals", () => {
  it("already_registered: '<child> is already registered for <season>.'; registration_closed: 'Registration for <season> closed while you were filling this in.'", async () => {
    const api = registrationApi(regSeasonWorld(), {
      link: openLinkPage({ children: [leoChild()] }),
    });
    const r = await renderApp(<Form />, { api, params: { childId: REG.leo, c: CODE } });
    await press(r, "register-grade-3");
    api.fail("POST", "/v1/registrations", { status: 409, code: "already_registered" });
    await press(r, "register-submit");
    expect(textOf(r.byTestId("register-error"))).toBe("Leo is already registered for Fall 2027.");
    api.fail("POST", "/v1/registrations", { status: 409, code: "registration_closed" });
    await press(r, "register-submit");
    expect(textOf(r.byTestId("register-error"))).toBe(
      "Registration for Fall 2027 closed while you were filling this in.",
    );
    expect(r.router.calls.filter((c) => c.method === "dismissTo")).toHaveLength(0);
  });
});

describe("[Navigation] the discard guard", () => {
  it("nothing picked: Back leaves without asking; a grade picked: 'Discard changes?'", async () => {
    const r = await form();
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    const r2 = await form();
    await press(r2, "register-grade-3");
    await r2.nav.requestBack();
    expect(r2.queryByTestId("discard-dialog")).not.toBeNull();
    expect(allText(r2)).toContain("Discard");
  });
});

itIsAccessibleLargest("[SC-006, FR-006, FR-007]", "the register form (grade picked)", async (v) => {
  const r = await form(REG.leo, undefined, v);
  await press(r, "register-grade-3");
  return r;
});
