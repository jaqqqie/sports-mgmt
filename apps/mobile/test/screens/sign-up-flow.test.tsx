/**
 * 037 (specs/037-sign-up-flow/brief.md, A2-A5, A7, A8): the three steps of a season sign-up on one route,
 * `/kids/sign-up?c=<code>`. Where each way of leaving lands is in `sign-up-stack.test.tsx`.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { SCHOOL_GRADES, sharingWordingV3 } from "@sm/domain";
import { act } from "@testing-library/react-native";
import { setDoubleTapGuard } from "@/features/registration/useDoubleTapGuard";
import { itIsAccessibleLargest, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { changeParams } from "../fake-api/mocks/expo-router";
import {
  CODE,
  DIVS,
  leoChild,
  ORG_NAME,
  openLinkPage,
  REG,
  sofiaChild,
  WORDING,
} from "../fake-api/registrations";
import { testIdOrder } from "../seasons-support";
import {
  expectStep,
  isDisabled,
  isSelected,
  linkApi,
  open,
  pickGrade,
  start,
  toCheck,
  watchRegistrations,
} from "../sign-up-support";

const NONE = "register-division-none";
const div = (i: number) => `register-division-${DIVS[i]?.id}`;
const recommended = (i: number) => `register-recommended-${DIVS[i]?.id}`;
const AGE_DIVISION = {
  id: "d1000000-0000-4000-8000-0000000000a9",
  name: "8U–9U",
  basis: "age",
  rangeFrom: 8,
  rangeTo: 9,
  weightLimitLb: null,
};
const withAge = (rangeFrom = 8, rangeTo = 9) => [
  ...DIVS.map((d) => ({ ...d })),
  { ...AGE_DIVISION, rangeFrom, rangeTo },
];

describe("[A2] step 2: the grade", () => {
  it("Register beside a child opens step 2 on the same route", async () => {
    const r = await open();
    await start(r);
    expectStep(r, 2);
    expect(r.router.calls).toEqual([]);
  });

  it("offers three grades near the child's age, none picked, and nothing to continue with", async () => {
    const r = await open();
    await start(r);
    for (const g of ["3", "4", "5"]) expect(isSelected(r, `register-grade-${g}`)).toBe(false);
    for (const g of ["2", "6"]) expect(r.queryByTestId(`register-grade-${g}`)).toBeNull();
    expect(isDisabled(r, "register-continue")).toBe(true);
  });

  it("a four-year-old is offered Pre-K, K and 1st", async () => {
    const r = await open(linkApi({ children: [sofiaChild({ ageOnAsOf: 4 })] }));
    await start(r, REG.sofia);
    for (const g of ["pre_k", "k", "1"])
      expect(r.queryByTestId(`register-grade-${g}`)).not.toBeNull();
  });

  it("'Other grade…' offers all 15, and the one picked is shown as picked", async () => {
    const r = await open();
    await start(r);
    await press(r, "register-other-grade");
    for (const g of SCHOOL_GRADES)
      expect(r.queryByTestId(`register-sheet-grade-${g}`)).not.toBeNull();
    await press(r, "register-sheet-grade-7");
    expect(isSelected(r, "register-grade-7")).toBe(true);
  });
});

describe("[A2] step 2: the division", () => {
  it("one match is preselected, marked Recommended and listed first", async () => {
    const r = await open();
    await start(r);
    await pickGrade(r, "3");
    expect(isSelected(r, div(1))).toBe(true);
    expect(r.queryByTestId(recommended(1))).not.toBeNull();
    expect(r.queryByTestId(recommended(0))).toBeNull();
    const order = testIdOrder(r);
    expect(order.indexOf(div(1))).toBeLessThan(order.indexOf(div(0)));
    expect(r.queryByTestId("register-pick-note")).toBeNull();
    expect(r.queryByTestId("register-fit-note")).toBeNull();
    expect(isDisabled(r, "register-continue")).toBe(false);
  });

  it("several match: nothing selected, a note says to pick, and Continue waits for it", async () => {
    const r = await open(linkApi({ divisions: withAge() }));
    await start(r);
    await pickGrade(r, "3");
    for (const id of [div(1), `register-division-${AGE_DIVISION.id}`, NONE])
      expect(isSelected(r, id)).toBe(false);
    expect(r.queryByTestId("register-pick-note")).not.toBeNull();
    expect(isDisabled(r, "register-continue")).toBe(true);
    await press(r, div(1));
    expect(isDisabled(r, "register-continue")).toBe(false);
  });

  it.each(["7", "pre_k", "not_in_school"])(
    "grade %s matches no division: 'let the club choose' is selected and a line says so",
    async (grade) => {
      const r = await open();
      await start(r);
      await pickGrade(r, grade);
      expect(isSelected(r, NONE)).toBe(true);
      expect(r.queryByTestId("register-fit-note")).not.toBeNull();
      for (let i = 0; i < DIVS.length; i++) expect(r.queryByTestId(recommended(i))).toBeNull();
      expect(isDisabled(r, "register-continue")).toBe(false);
    },
  );

  it("an age division still matches a pre-K child", async () => {
    const r = await open(
      linkApi({ children: [sofiaChild({ ageOnAsOf: 4 })], divisions: withAge(4, 5) }),
    );
    await start(r, REG.sofia);
    await pickGrade(r, "pre_k");
    expect(isSelected(r, `register-division-${AGE_DIVISION.id}`)).toBe(true);
    expect(r.queryByTestId("register-fit-note")).toBeNull();
  });

  it("another division may be picked (with a note), or left to the club, and that is what is sent", async () => {
    const api = linkApi();
    const { sent } = watchRegistrations(api);
    const r = await open(api);
    await start(r);
    await pickGrade(r, "3");
    await press(r, div(2));
    expect(r.queryByTestId("register-offrange-note")).not.toBeNull();
    expect(r.queryByTestId("register-move-note")).not.toBeNull();
    await press(r, NONE);
    await press(r, "register-continue");
    await press(r, "details-continue");
    await press(r, "register-submit");
    expect(sent.at(-1)?.divisionId).toBeNull();
  });
});

describe("[A3, A4] step 4: check and sign up", () => {
  it("sends the child, grade, division, the current wording version and the details", async () => {
    const api = linkApi();
    const { sent } = watchRegistrations(api);
    const r = await open(api);
    await toCheck(r);
    expectStep(r, 4);
    await press(r, "register-submit");
    expect(sent).toEqual([
      {
        id: expect.stringMatching(/^[0-9a-f-]{36}$/),
        code: CODE,
        childId: REG.leo,
        grade: "3",
        divisionId: DIVS[1].id,
        sharingWordingVersion: WORDING,
        details: expect.objectContaining({ addressWithheld: false }),
      },
    ]);
  });

  it("shows the current words, one line per guardian, all before the button", async () => {
    const r = await open();
    await toCheck(r);
    const words = sharingWordingV3({
      childFirstName: "Leo",
      orgName: ORG_NAME,
      guardians: leoChild().guardians,
      items: ["address", "contact_1", "health"],
    });
    expect(textOf(r.byTestId("register-sharing-heading"))).toContain(words.heading);
    expect(textOf(r.byTestId("register-sharing-child"))).toContain(words.child);
    const lines = r.view.getAllByTestId("register-sharing-guardian").map((n) => textOf(n));
    expect(lines).toHaveLength(words.guardians.length);
    words.guardians.forEach((g, i) => {
      expect(lines[i]).toContain(g.name);
      expect(lines[i]).toContain(g.detail);
    });
    expect(textOf(r.byTestId("register-sharing-closing"))).toContain(words.closing);
    const order = testIdOrder(r);
    const button = order.indexOf("register-submit");
    for (const id of ["heading", "child", "guardian", "closing"])
      expect(order.lastIndexOf(`register-sharing-${id}`)).toBeLessThan(button);
    expect(order.indexOf("register-fee-note")).toBeLessThan(button);
  });

  it("the fee note differs for paid in the app, paid directly and no fee", async () => {
    const note = async (fee: Record<string, unknown> | null) => {
      const r = await open(linkApi({ fee }));
      await toCheck(r);
      return textOf(r.byTestId("register-fee-note"));
    };
    const inApp = await note({ amountCents: 15000, cardPayments: true });
    const direct = await note({ amountCents: 15000, cardPayments: false });
    const none = await note(null);
    expect(inApp).toContain("$150");
    expect(direct).toContain("$150");
    expect(none).not.toContain("$");
    expect(new Set([inApp, direct, none]).size).toBe(3);
  });

  it("the summary goes back to step 2 with the answers", async () => {
    const r = await open();
    await toCheck(r);
    await press(r, "register-summary");
    expectStep(r, 2);
    expect(isSelected(r, "register-grade-3")).toBe(true);
  });
});

describe("[A7] a retry never signs a child up twice", () => {
  it("after a request that never arrived, the same id is sent again", async () => {
    const api = linkApi();
    const net = watchRegistrations(api);
    const r = await open(api);
    await toCheck(r);
    net.fail("never_arrives");
    await press(r, "register-submit");
    expectStep(r, 4);
    await press(r, "banner-retry");
    expect(net.sent).toHaveLength(2);
    expect(net.sent[1]?.id).toBe(net.sent[0]?.id);
  });

  it("after a lost answer with nothing changed, the same id is sent and the sign-up completes", async () => {
    const api = linkApi();
    const net = watchRegistrations(api);
    const r = await open(api);
    await toCheck(r);
    net.fail("answer_lost");
    await press(r, "register-submit");
    await press(r, "banner-retry");
    expect(net.sent[1]?.id).toBe(net.sent[0]?.id);
    expect(api.reg.rows).toHaveLength(1);
    expect(r.router.calls.map((c) => c.method)).toContain("dismissTo");
  });

  it.each([
    ["grade", "register-grade-4"],
    ["division", div(2)],
  ])(
    "after a lost answer, changing the %s sends a new id; 'already registered' is shown, not success",
    async (_what, change) => {
      const api = linkApi();
      const net = watchRegistrations(api);
      const r = await open(api);
      await toCheck(r);
      net.fail("answer_lost");
      await press(r, "register-submit");
      await press(r, "register-summary");
      await press(r, change);
      await press(r, "register-continue");
      await press(r, "details-continue");
      await press(r, "register-submit");
      expect(net.sent[1]?.id).not.toBe(net.sent[0]?.id);
      expect(r.queryByTestId("register-error")).not.toBeNull();
      expectStep(r, 4);
      expect(r.router.calls).toEqual([]);
      expect(api.reg.rows).toHaveLength(1);
    },
  );

  it("two children never share an id, and each keeps its own", async () => {
    const api = linkApi();
    const net = watchRegistrations(api);
    const r = await open(api);
    await toCheck(r, REG.leo, "3");
    net.fail("never_arrives");
    await press(r, "register-submit");
    for (let i = 0; i < 3; i++) await press(r, "signup-back");
    await toCheck(r, REG.sofia, "5");
    net.fail("never_arrives");
    await press(r, "register-submit");
    for (let i = 0; i < 3; i++) await press(r, "signup-back");
    await start(r, REG.leo);
    await press(r, "register-continue");
    await press(r, "details-continue");
    await press(r, "register-submit");
    const [leo, sofia, again] = net.sent;
    expect(sofia?.childId).toBe(REG.sofia);
    expect(sofia?.id).not.toBe(leo?.id);
    expect(again?.id).toBe(leo?.id);
  });
});

describe("[A5] answers survive Back", () => {
  it("from step 3 to 2 to 1, and for each child apart", async () => {
    const r = await open();
    await start(r);
    await pickGrade(r, "4");
    await press(r, div(2));
    await press(r, "register-continue");
    await press(r, "signup-back");
    expectStep(r, 2);
    expect(isSelected(r, "register-grade-4")).toBe(true);
    expect(isSelected(r, div(2))).toBe(true);
    await press(r, "signup-back");
    expectStep(r, 1);
    await start(r, REG.sofia);
    expect(isDisabled(r, "register-continue")).toBe(true);
    await pickGrade(r, "5");
    await press(r, "signup-back");
    await start(r, REG.leo);
    expect(isSelected(r, "register-grade-4")).toBe(true);
    expect(isSelected(r, div(2))).toBe(true);
  });

  it("the system Back goes from 4 to 3 to 2 to 1 without asking", async () => {
    const r = await open();
    await toCheck(r);
    await r.nav.requestBack();
    expectStep(r, 3);
    await r.nav.requestBack();
    expectStep(r, 2);
    await r.nav.requestBack("POP");
    expectStep(r, 1);
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(false);
  });
});

describe("[A5] leaving asks once a grade is picked", () => {
  const onStep1WithGrade = async () => {
    const r = await open();
    await start(r);
    await pickGrade(r, "3");
    await press(r, "signup-back");
    return r;
  };

  it("from step 1: Keep editing stays, Discard leaves", async () => {
    const r = await onStep1WithGrade();
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
    await press(r, "discard-cancel");
    expect(r.nav.left).toBe(false);
    await r.nav.requestBack();
    await press(r, "discard-confirm");
    expect(r.nav.left).toBe(true);
  });

  it("Close on step 2 asks", async () => {
    const r = await open();
    await start(r);
    await pickGrade(r, "3");
    await press(r, "signup-close");
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });

  it("with nothing picked nothing asks, from step 1 even after visiting step 2", async () => {
    const r = await open();
    await start(r);
    await press(r, "signup-back");
    await r.nav.requestBack();
    expect(r.queryByTestId("discard-dialog")).toBeNull();
    expect(r.nav.left).toBe(true);
  });
});

describe("[A8] states while filling in", () => {
  const closed = { state: "closed", orgName: ORG_NAME, seasonName: "Fall 2027" };

  it("the link closing on step 2 keeps the step; the send then shows the refusal", async () => {
    const api = linkApi();
    const r = await open(api);
    await start(r);
    await pickGrade(r, "3");
    api.reg.link = closed;
    api.reg.closedNow = true;
    await r.nav.refocus();
    await r.settle();
    expectStep(r, 2);
    expect(isSelected(r, div(1))).toBe(true);
    await press(r, "register-continue");
    await press(r, "details-continue");
    await press(r, "register-submit");
    expect(r.queryByTestId("register-error")).not.toBeNull();
    expect(r.router.calls).toEqual([]);
  });

  it("the link closing on step 3 keeps the step and its words", async () => {
    const api = linkApi();
    const r = await open(api);
    await toCheck(r);
    const before = textOf(r.byTestId("signup-step-4"));
    api.reg.link = closed;
    api.reg.closedNow = true;
    await r.nav.refocus();
    await r.settle();
    expectStep(r, 4);
    expect(textOf(r.byTestId("signup-step-4"))).toBe(before);
    await press(r, "register-submit");
    expect(r.queryByTestId("register-error")).not.toBeNull();
  });

  it("offline: a banner with Retry, and the retry completes the sign-up", async () => {
    const api = linkApi();
    const r = await open(api);
    await toCheck(r);
    api.fail("POST", "/v1/registrations", "network");
    await press(r, "register-submit");
    expect(api.reg.rows).toHaveLength(0);
    await press(r, "banner-retry");
    expect(api.reg.rows).toHaveLength(1);
  });

  it("an already registered child's refusal stays on step 3", async () => {
    const api = linkApi();
    const r = await open(api);
    await toCheck(r);
    api.fail("POST", "/v1/registrations", { status: 409, code: "already_registered" });
    await press(r, "register-submit");
    expect(r.queryByTestId("register-error")).not.toBeNull();
    expect(r.router.calls).toEqual([]);
  });
});

describe("[037 review] after the reviews", () => {
  it("the second tap of a double tap on Continue does not sign the child up", async () => {
    const restore = setDoubleTapGuard(60_000);
    const api = linkApi();
    const { sent } = watchRegistrations(api);
    const r = await open(api);
    await toCheck(r);
    await press(r, "register-submit");
    expect(sent).toHaveLength(0);
    restore();
    setDoubleTapGuard(0);
    await press(r, "register-submit");
    expect(sent).toHaveLength(1);
  });

  it("after 'already registered', step 1 no longer offers Register for that child", async () => {
    const api = linkApi();
    const net = watchRegistrations(api);
    const r = await open(api);
    await toCheck(r);
    net.fail("answer_lost");
    await press(r, "register-submit");
    await press(r, "register-summary");
    await press(r, "register-grade-4");
    await press(r, "register-continue");
    await press(r, "details-continue");
    api.reg.link = openLinkPage({
      children: [leoChild({ registration: { divisionName: "3rd–4th" } }), sofiaChild()],
    });
    await press(r, "register-submit");
    await r.settle();
    for (let i = 0; i < 3; i++) await press(r, "signup-back");
    expect(r.queryByTestId(`signup-register-${REG.leo}`)).toBeNull();
    expect(r.queryByTestId(`signup-registered-${REG.leo}`)).not.toBeNull();
  });

  it("a request that never ends becomes the offline banner, and the retry sends the same id", async () => {
    const api = linkApi();
    const impl = api as unknown as { handle(i: unknown, init?: unknown): Promise<unknown> };
    const net = watchRegistrations(api);
    const answering = impl.handle;
    const r = await open(api);
    await toCheck(r);
    const stalled: { id: string }[] = [];
    impl.handle = (i, init) => {
      if (!String(i).endsWith("/v1/registrations")) return answering(i, init);
      stalled.push(JSON.parse((init as { body: string }).body));
      return new Promise(() => {});
    };
    const real = globalThis.setTimeout;
    const spy = jest
      .spyOn(globalThis, "setTimeout")
      .mockImplementation(((fn: () => void, ms?: number) =>
        real(fn, ms !== undefined && ms >= 10_000 ? 0 : ms)) as typeof setTimeout);
    await press(r, "register-submit");
    spy.mockRestore();
    expect(r.queryByTestId("banner-retry")).not.toBeNull();
    impl.handle = answering;
    await press(r, "banner-retry");
    expect(net.sent.at(-1)?.id).toBe(stalled[0]?.id);
  });
});

describe("[A5] another season's link opened over a sign-up", () => {
  const OTHER = "ZZZZZZZZZZZZZZZZZZZZZZ";
  // The fake server knows one code: any other link is an unknown one, which is enough to tell the pages apart.
  const openOther = async (r: Awaited<ReturnType<typeof open>>) => {
    await act(async () => changeParams({ c: OTHER }));
    await r.settle();
  };

  it("asks first when a grade is picked, and Keep editing keeps the answers and the season", async () => {
    const r = await open();
    await toCheck(r);
    await openOther(r);
    expect(r.queryByTestId("signup-switch-cancel")).not.toBeNull();
    await press(r, "signup-switch-cancel");
    expect(r.queryByTestId("signup-step-4")).not.toBeNull();
    expect(harness.setParams.at(-1)?.c).not.toBe(OTHER);
    expect(harness.setParams.at(-1)?.c).toBeTruthy();
  });

  it("Discard shows the other season from step 1", async () => {
    const r = await open();
    await toCheck(r);
    await openOther(r);
    await press(r, "signup-switch-confirm");
    await r.settle();
    expect(r.queryByTestId("signup-step-4")).toBeNull();
    expect(r.queryByTestId("signup-invalid")).not.toBeNull();
    expect(r.queryByTestId("signup-switch-cancel")).toBeNull();
  });

  it("with nothing picked it switches without asking", async () => {
    const r = await open();
    await openOther(r);
    expect(r.queryByTestId("signup-switch-cancel")).toBeNull();
    expect(r.queryByTestId("signup-invalid")).not.toBeNull();
  });
});

itIsAccessibleLargest("[037 A9]", "step 2 with a grade picked", async (v) => {
  const r = await open(linkApi(), v);
  await start(r);
  await pickGrade(r, "3");
  expectStep(r, 2);
  return r;
});

itIsAccessibleLargest("[037 A9]", "step 4 (the check)", async (v) => {
  const r = await open(linkApi({ fee: { amountCents: 15000, cardPayments: true } }), v);
  await toCheck(r);
  expectStep(r, 4);
  return r;
});
