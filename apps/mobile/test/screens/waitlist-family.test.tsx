/** 050 A5, A6: the child's page entry and "Pay by", and Home's offer row. */
import { describe, expect, it } from "@jest/globals";
import Home from "@/app/(tabs)/home/index";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import { itIsAccessibleLargest, press } from "../_support";
import { ORG_NAME, REG, registrationApi } from "../fake-api/registrations";
import { withWaitlist } from "../fake-api/waitlist";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";
import { famApi, famEvents } from "../schedules-support";

const ENTRY = "ab000000-0000-4000-8000-000000000001";
const CODE = "AbCdEfGhIjKlMnOpQrStUv";
const entry = (over: Record<string, unknown> = {}) => ({
  entryId: ENTRY,
  seasonName: "Fall 2027",
  orgName: ORG_NAME,
  divisionName: "5th",
  joinedAt: "2027-06-01T15:00:00.000Z",
  joinedBy: { name: "Priya Ortega", isMe: true },
  position: 4,
  offerUntil: null,
  code: CODE,
  ...over,
});
const offered = () => entry({ position: null, offerUntil: "2027-06-20" });

/** The child's registrations answer, with `waitlist` and the given items. */
function childApi(waitlist: unknown[], items: unknown[] = []) {
  const a = registrationApi(
    { me: aliceMe, children: [c1AsAlice()] as never, activity: { [ID.c1]: [] } },
    { childItems: { [ID.c1]: [] } },
  );
  const state = { waitlist };
  const impl = a as unknown as { handle(i: unknown, o?: { method?: string }): Promise<unknown> };
  const inner = impl.handle.bind(impl);
  impl.handle = async (input, init) =>
    (init?.method ?? "GET") === "GET" && String(input).endsWith("/registrations")
      ? { ok: true, status: 200, json: async () => ({ items, waitlist: state.waitlist }) }
      : inner(input, init);
  return Object.assign(withWaitlist(a), { registrations: state });
}
const open = (a: ReturnType<typeof childApi>) =>
  renderApp(<ChildProfile />, { api: a, params: { childId: ID.c1 } });

describe("[050] the child's page", () => {
  it("leaving the line asks first; Cancel keeps it", async () => {
    const a = childApi([entry()]);
    const r = await open(a);
    expect(r.queryByTestId("child-seasons-none")).toBeNull();
    expect(r.queryByTestId(`waitlist-finish-${ENTRY}`)).toBeNull();
    await press(r, `waitlist-leave-${ENTRY}`);
    await press(r, "waitlist-leave-ask-cancel");
    expect(a.waitlist.calls).toHaveLength(0);
    await press(r, `waitlist-leave-${ENTRY}`);
    a.registrations.waitlist = [];
    await press(r, "waitlist-leave-ask-confirm");
    expect(a.waitlist.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `DELETE /v1/children/${ID.c1}/waitlist/${ENTRY}`,
    ]);
    expect(r.queryByTestId(`child-waitlist-${ENTRY}`)).toBeNull();
  });

  it("an offer: Finish sign-up opens the season's page; turning it down asks first", async () => {
    const a = childApi([offered()]);
    const r = await open(a);
    await press(r, `waitlist-finish-${ENTRY}`);
    expect(r.router.lastHref()).toContain(CODE);
    await press(r, `waitlist-leave-${ENTRY}`);
    expect(r.queryByTestId("waitlist-leave-ask-dialog")).not.toBeNull();
    expect(a.waitlist.calls).toHaveLength(0);
  });

  it("an unpaid sign-up from an offer says when to pay by; others don't", async () => {
    const item = (payBy: string | null) => ({
      id: REG.regLeo,
      seasonName: "Fall 2027",
      orgName: ORG_NAME,
      division: { name: "5th" },
      registeredBy: { name: "Priya Ortega", isMe: true },
      registeredAt: "2027-06-01T15:00:00.000Z",
      seasonStartDate: "2027-08-03",
      can: { withdraw: true },
      team: null,
      fee: {
        status: "unpaid",
        amountCents: 15000,
        paid: null,
        refunded: null,
        can: { pay: false },
        payBy,
      },
    });
    const due = await open(childApi([], [item("2027-06-20")]));
    expect(due.queryByTestId("child-pay-by")).not.toBeNull();
    const none = await open(childApi([], [item(null)]));
    expect(none.queryByTestId("child-pay-by")).toBeNull();
  });
});

describe("[050 A6] Home", () => {
  it("'No thanks' asks first, then turns the offer down", async () => {
    const api = withWaitlist(famApi());
    api.seed({
      family: {
        events: famEvents(),
        needsYou: [
          {
            kind: "place_offer",
            entryId: ENTRY,
            child: { id: REG.leo, name: "Leo" },
            seasonId: "5a111111-0000-4000-8000-000000000028",
            seasonName: "Fall 2027",
            orgName: ORG_NAME,
            divisionName: "5th",
            offerUntil: "2027-09-20",
            code: CODE,
          },
        ],
      },
    });
    const r = await renderApp(<Home />, { api });
    await press(r, `home-needs-decline-offer-${ENTRY}`);
    await press(r, "waitlist-leave-ask-cancel");
    expect(api.waitlist.calls).toHaveLength(0);
    await press(r, `home-needs-decline-offer-${ENTRY}`);
    await press(r, "waitlist-leave-ask-confirm");
    expect(api.waitlist.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      `DELETE /v1/children/${REG.leo}/waitlist/${ENTRY}`,
    ]);
  });

  it("an offer is a Needs you row that opens the season's sign-up page", async () => {
    const api = famApi();
    api.seed({
      family: {
        events: famEvents(),
        needsYou: [
          {
            kind: "place_offer",
            entryId: ENTRY,
            child: { id: REG.leo, name: "Leo" },
            seasonId: "5a111111-0000-4000-8000-000000000028",
            seasonName: "Fall 2027",
            orgName: ORG_NAME,
            divisionName: "5th",
            offerUntil: "2027-09-20",
            code: CODE,
          },
        ],
      },
    });
    const r = await renderApp(<Home />, { api });
    await press(r, `home-needs-action-offer-${ENTRY}`);
    expect(r.router.lastHref()).toContain(CODE);
  });
});

itIsAccessibleLargest("[050]", "the child's page with an offer", (v) =>
  renderApp(<ChildProfile />, { api: childApi([offered()]), params: { childId: ID.c1 }, ...v }),
);
