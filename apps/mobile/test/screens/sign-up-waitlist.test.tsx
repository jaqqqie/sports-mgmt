/**
 * 050 A2, A3, A4, A6, A8: full divisions on the sign-up page, joining the line, offers, and sign-ups that have closed.
 */
import { describe, expect, it } from "@jest/globals";
import { setDoubleTapGuard } from "@/features/registration/useDoubleTapGuard";
import { itIsAccessibleLargest, press } from "../_support";
import {
  CODE,
  DIVS,
  leoChild,
  openLinkPage,
  REG,
  registrationApi,
  regSeasonWorld,
  sofiaChild,
} from "../fake-api/registrations";
import { withWaitlist } from "../fake-api/waitlist";
import {
  expectStep,
  isDisabled,
  isSelected,
  open,
  pickGrade,
  start,
  toCheck,
  watchRegistrations,
} from "../sign-up-support";
import { applyNav } from "../stack-sim";

const [, MIDDLE, FIFTH] = DIVS;
const FULL = { left: null, full: true, waiting: 3 };
const OPEN = { left: null, full: false, waiting: null };
const NONE = "register-division-none";
const option = (id: string) => `register-division-${id}`;

/** The divisions with `3rd–4th` (Leo's one fit) as given; the others open unless given. */
const divisions = (middle: object = FULL, others: object = OPEN) =>
  DIVS.map((d) => ({ ...d, places: d.id === MIDDLE.id ? middle : others }));
const waiting = (over: Record<string, unknown> = {}) => ({
  entryId: "ab000000-0000-4000-8000-000000000001",
  divisionId: FIFTH.id,
  divisionName: FIFTH.name,
  position: 2,
  offerUntil: null,
  ...over,
});
const offer = waiting({ position: null, offerUntil: "2027-06-20" });

const api = (link: Record<string, unknown> = {}) =>
  withWaitlist(
    registrationApi(regSeasonWorld(), {
      link: openLinkPage({
        children: [leoChild(), sofiaChild()],
        divisions: divisions(),
        waitlistOpen: true,
        signUpsClosed: false,
        ...link,
      }),
    }),
  );

const toDivisions = async (a = api(), childId: string = REG.leo, grade = "3") => {
  const r = await open(a);
  await start(r, childId);
  await pickGrade(r, grade);
  return r;
};
const toJoin = async (a = api()) => {
  const r = await toDivisions(a);
  await press(r, option(MIDDLE.id));
  await press(r, "register-continue");
  return r;
};

describe("[050 A2] the divisions", () => {
  it("a full fit is not preselected, and 'let the club choose' is hidden", async () => {
    const r = await toDivisions();
    expect(isSelected(r, option(MIDDLE.id))).toBe(false);
    expect(isDisabled(r, option(MIDDLE.id))).toBe(false);
    expect(r.queryByTestId(NONE)).toBeNull();
    expect(isDisabled(r, "register-continue")).toBe(true);
  });

  it("with the waitlist off a full division can't be picked (A8)", async () => {
    const r = await toDivisions(api({ waitlistOpen: false }));
    expect(isDisabled(r, option(MIDDLE.id))).toBe(true);
    expect(r.queryByTestId(`register-places-${MIDDLE.id}`)).not.toBeNull();
  });

  it("with places the single fit is preselected and the choice stays", async () => {
    const r = await toDivisions(api({ divisions: divisions({ ...OPEN, left: 3 }) }));
    expect(isSelected(r, option(MIDDLE.id))).toBe(true);
    expect(r.queryByTestId(NONE)).not.toBeNull();
    expect(r.queryByTestId(`register-places-${MIDDLE.id}`)).not.toBeNull();
    expect(r.queryByTestId(`register-places-${FIFTH.id}`)).toBeNull();
  });

  it("every division full: 'let the club choose' is hidden even when none fits", async () => {
    const r = await toDivisions(api({ divisions: divisions(FULL, FULL) }), REG.leo, "9");
    expect(r.queryByTestId(NONE)).toBeNull();
  });
});

describe("[050] 'let the club choose' with an offer", () => {
  it("is not offered when the only division open to the child is the offered one", async () => {
    const a = api({
      children: [leoChild({ waitlist: offer })],
      divisions: divisions(FULL, FULL),
    });
    const r = await toDivisions(a, REG.leo, "9");
    expect(r.queryByTestId(NONE)).toBeNull();
  });
});

describe("[050 A3] joining", () => {
  it("a full division opens the join page, not the details step, and joins with the words shown", async () => {
    const a = api();
    const r = await toJoin(a);
    expect(r.queryByTestId("signup-join")).not.toBeNull();
    expect(r.queryByTestId("signup-step-3")).toBeNull();
    await press(r, "waitlist-join");
    expect(a.waitlist.calls).toEqual([
      {
        method: "POST",
        path: "/v1/registration-links/waitlist",
        body: expect.objectContaining({
          code: CODE,
          childId: REG.leo,
          grade: "3",
          divisionId: MIDDLE.id,
          sharingWordingVersion: "waitlist.sharing.v1",
        }),
      },
    ]);
    // The page is replaced by the child's page: one Family root, the child over it, no sign-up left behind.
    const stack = applyNav(["/(tabs)/kids", `/(tabs)/kids/sign-up?c=${CODE}`], r.router.calls);
    expect(stack).toEqual(["/(tabs)/kids", `/(tabs)/kids/${REG.leo}`]);
    expect(r.router.calls.some((c) => c.href?.includes("pay"))).toBe(false);
  });

  it("a second tap right after Continue joins nothing", async () => {
    const restore = setDoubleTapGuard(60_000);
    const a = api();
    const r = await toJoin(a);
    await press(r, "waitlist-join");
    expect(a.waitlist.calls).toHaveLength(0);
    restore();
    setDoubleTapGuard(0);
  });

  it("a retry after a failure keeps the id", async () => {
    const a = api();
    a.waitlist.refuse("POST", /waitlist$/, 500, "internal");
    const r = await toJoin(a);
    await press(r, "waitlist-join");
    expect(r.queryByTestId("waitlist-join-error")).not.toBeNull();
    await press(r, "waitlist-join");
    const ids = a.waitlist.calls.map((c) => (c.body as { id: string }).id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it.each(["division_open", "waitlist_off", "already_waiting"])(
    "%s: back to the divisions, read again, with a notice",
    async (code) => {
      const a = api();
      a.waitlist.refuse("POST", /waitlist$/, 409, code);
      const r = await toJoin(a);
      const reads = a.reg.requests.length;
      await press(r, "waitlist-join");
      expectStep(r, 2);
      expect(r.queryByTestId("division-notice")).not.toBeNull();
      expect(a.reg.requests.length).toBeGreaterThan(reads);
    },
  );

  it("a replay whose entry has ended goes back, reads again, and the next try is a new request", async () => {
    const a = api();
    a.waitlist.refuse("POST", /waitlist$/, 410, "gone");
    const r = await toJoin(a);
    const reads = a.reg.requests.length;
    await press(r, "waitlist-join");
    expectStep(r, 2);
    expect(r.queryByTestId("division-notice")).not.toBeNull();
    expect(a.reg.requests.length).toBeGreaterThan(reads);
    await press(r, "register-continue");
    await press(r, "waitlist-join");
    const ids = a.waitlist.calls.map((c) => (c.body as { id: string }).id);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it("Back and 'pick another' go a step back; Close asks before the answers are lost", async () => {
    const r = await toJoin();
    await press(r, "waitlist-other");
    expectStep(r, 2);
    await press(r, "register-continue");
    await r.nav.requestBack();
    await r.settle();
    expectStep(r, 2);
    await press(r, "register-continue");
    await press(r, "signup-close");
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });
});

describe("[050 A4] the last place goes meanwhile", () => {
  it("SM064: back to the divisions with the page read again, and nothing typed is lost", async () => {
    const a = api({ divisions: divisions(OPEN) });
    a.waitlist.refuse("POST", /\/v1\/registrations$/, 409, "division_full");
    const sent = watchRegistrations(a);
    const r = await open(a);
    await toCheck(r);
    a.reg.link = { ...a.reg.link, divisions: divisions() };
    await press(r, "register-submit");
    expectStep(r, 2);
    expect(r.queryByTestId("division-notice")).not.toBeNull();
    expect(isSelected(r, option(MIDDLE.id))).toBe(true);
    expect(sent.sent).toHaveLength(1);
    await press(r, "register-continue");
    expect(r.queryByTestId("signup-join")).not.toBeNull();
  });
});

describe("[050 A6] a child with a place in line or an offer", () => {
  it("an offer: the normal sign-up with that division chosen, though it is full", async () => {
    const a = api({
      children: [leoChild({ waitlist: offer })],
      divisions: divisions(OPEN, FULL),
    });
    const r = await open(a);
    expect(r.queryByTestId(`signup-waiting-${REG.leo}`)).not.toBeNull();
    await start(r);
    await pickGrade(r, "3");
    expect(isSelected(r, option(FIFTH.id))).toBe(true);
    await press(r, "register-continue");
    await press(r, "details-continue");
    expect(r.queryByTestId("register-leaves-line")).toBeNull();
  });

  it("signing up for another division says first that the line is left", async () => {
    const r = await open(
      api({ children: [leoChild({ waitlist: waiting() })], divisions: divisions(OPEN) }),
    );
    await toCheck(r);
    expect(r.queryByTestId("register-leaves-line")).not.toBeNull();
  });

  it("a child already in line can't join another line", async () => {
    const r = await toDivisions(api({ children: [leoChild({ waitlist: waiting() })] }));
    expect(isDisabled(r, option(MIDDLE.id))).toBe(true);
  });

  it("after closing: the offered child finishes for that division only; others may join the line", async () => {
    const closed = {
      signUpsClosed: true,
      divisions: divisions(FULL, FULL),
      children: [leoChild({ waitlist: offer }), sofiaChild()],
    };
    const r = await open(api(closed));
    expect(r.queryByTestId("signup-closed-note")).not.toBeNull();
    expect(r.queryByTestId(`signup-register-${REG.sofia}`)).not.toBeNull();
    await start(r);
    await pickGrade(r, "3");
    expect(isDisabled(r, option(MIDDLE.id))).toBe(true);
    expect(isSelected(r, option(FIFTH.id))).toBe(true);
    expect(r.queryByTestId(NONE)).toBeNull();
  });

  it("after closing with the waitlist closed, only the offer can be acted on", async () => {
    const r = await open(
      api({
        signUpsClosed: true,
        waitlistOpen: false,
        divisions: divisions(FULL, FULL),
        children: [leoChild({ waitlist: offer }), sofiaChild()],
      }),
    );
    expect(r.queryByTestId(`signup-register-${REG.leo}`)).not.toBeNull();
    expect(r.queryByTestId(`signup-register-${REG.sofia}`)).toBeNull();
  });
});

itIsAccessibleLargest("[050]", "the join page", async (v) => {
  const r = await open(api(), v);
  await start(r);
  await pickGrade(r, "3");
  await press(r, option(MIDDLE.id));
  await press(r, "register-continue");
  return r;
});
