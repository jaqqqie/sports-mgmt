/** 047 A5, A7: what an admin sees of a sign-up's answers, and hiding an address. */
import { describe, expect, it } from "@jest/globals";
import { act, within } from "@testing-library/react-native";
import View from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]";
import { allText, itIsAccessibleLargest, press } from "../_support";
import {
  ADDRESS,
  guardianId,
  REG,
  registrationApi,
  regSeasonWorld,
  row,
} from "../fake-api/registrations";
import { renderApp, setScreenFocused } from "../render";
import { ORG1, SID } from "../seasons-support";

const SHARED = {
  shared: ["address", "contact_1", "health", "doctor"],
  answers: {
    jersey: null,
    pants: null,
    tshirt: null,
    shorts: null,
    headIn: null,
    heightIn: null,
    weightLb: null,
    tackleSeasons: null,
    jerseyNumbers: null,
    volunteer: null,
    siblingsTogether: null,
  },
  contacts: { contact_1: null, contact_2: null },
  school: null,
  given: ["address", "health"],
  hidden: [],
  hiddenBy: [],
  addressWithheld: false,
  hiddenFrom: [],
};
const MARK = {
  guardianId: guardianId(1),
  guardianName: "Sam Ortega",
  orgName: "Chargers",
  school: false,
  mine: true,
  orderDate: "2027-01-05",
  setAt: "2027-01-06T12:00:00.000Z",
  setByName: "Dana",
};

function api(
  over: { details?: unknown; can?: Record<string, boolean>; refuse?: [number, string] } = {},
) {
  const a = registrationApi(regSeasonWorld(), {
    rows: [row({ id: REG.regLeo, childId: REG.leo, firstName: "Leo", lastName: "Ortega" })],
  });
  const calls: { method: string; path: string; body: unknown }[] = [];
  let details = "details" in over ? over.details : SHARED;
  const impl = a as unknown as { handle(i: unknown, init?: unknown): Promise<unknown> };
  const inner = impl.handle.bind(impl);
  const answer = (status: number, json: unknown) => ({
    ok: status < 300,
    status,
    json: async () => json,
    text: async () => JSON.stringify(json),
  });
  const page = async (input: string) => {
    const res = (await inner(input, {})) as { json(): Promise<Record<string, unknown>> };
    const body = await res.json();
    return {
      ...body,
      can: { ...(body.can as object), openPrivate: true, hideAddress: true, ...over.can },
      details,
    };
  };
  impl.handle = async (input, init) => {
    const url = String(input);
    const method = (init as { method?: string })?.method ?? "GET";
    const one = url.indexOf(`/registrations/${REG.regLeo}`);
    if (one === -1) return inner(input, init);
    const rest = url.slice(one + `/registrations/${REG.regLeo}`.length);
    const body = (init as { body?: string })?.body;
    if (method !== "GET") calls.push({ method, path: rest, body: body && JSON.parse(body) });
    if (rest === "") return answer(200, await page(url));
    if (rest === "/private-details")
      return answer(200, {
        address: ADDRESS,
        health: { nothing: false, note: "Peanut allergy" },
        doctor: null,
        insurance: null,
        hidden: [],
      });
    if (rest.endsWith("/address-restriction")) {
      if (over.refuse)
        return answer(over.refuse[0], { error: { code: over.refuse[1], message: "fake" } });
      details = { ...SHARED, hiddenFrom: method === "PUT" ? [MARK] : [] };
      return answer(200, await page(url.slice(0, one + `/registrations/${REG.regLeo}`.length)));
    }
    return inner(input, init);
  };
  return { a, calls };
}
const params = { orgId: ORG1, seasonId: SID.fall27, registrationId: REG.regLeo };
const open = (a = api().a, extra = {}) => renderApp(<View />, { api: a, params, ...extra });
const cachesHold = (r: Awaited<ReturnType<typeof open>>, text: string) =>
  JSON.stringify([
    r.queryClient
      .getQueryCache()
      .getAll()
      .map((q) => q.state.data),
    r.queryClient
      .getMutationCache()
      .getAll()
      .map((m) => m.state.data),
  ]).includes(text);

describe("[047 A5] private details", () => {
  it("take one more tap, and stay out of every cache", async () => {
    const { a, calls } = api();
    const r = await open(a);
    expect(allText(r)).not.toContain("Peanut");
    expect(calls).toEqual([]);
    await press(r, "registration-private-open");
    expect(calls.map((c) => c.path)).toEqual(["/private-details"]);
    expect(allText(r)).toContain("Peanut");
    expect(cachesHold(r, "Peanut")).toBe(false);
  });

  it("are dropped when the app goes to the background", async () => {
    const r = await open();
    await press(r, "registration-private-open");
    await act(async () => r.device.appState.emit("background"));
    expect(allText(r)).not.toContain("Peanut");
    expect(r.queryByTestId("registration-private-open")).not.toBeNull();
  });

  it("are dropped on leaving the page", async () => {
    const r = await open();
    await press(r, "registration-private-open");
    await setScreenFocused(false);
    await setScreenFocused(true);
    expect(allText(r)).not.toContain("Peanut");
  });

  it("show nothing when nothing was shared or allowed", async () => {
    const r = await open(api({ details: null }).a);
    expect(r.queryByTestId("registration-details")).toBeNull();
  });

  it("tell the admin when the family left the address out", async () => {
    const r = await open(api({ details: { ...SHARED, given: [], addressWithheld: true } }).a);
    expect(r.queryByTestId("registration-address-withheld")).not.toBeNull();
    expect(r.queryByTestId("registration-private-open")).toBeNull();
  });
});

describe("[047 A7] hiding an address", () => {
  it("needs the date and the club's copy; the school is left alone unless ticked", async () => {
    const { a, calls } = api();
    const r = await open(a);
    await press(r, `registration-hide-${guardianId(1)}`);
    const disabled = () => r.byTestId("registration-hide-save").props.accessibilityState.disabled;
    await press(r, "registration-hide-holds");
    expect(disabled()).toBe(true);
    await press(r, "registration-hide-date");
    await press(r, "registration-hide-date-done");
    await press(r, "registration-hide-save");
    expect(calls).toEqual([
      {
        method: "PUT",
        path: `/guardians/${guardianId(1)}/address-restriction`,
        body: {
          orderDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
          holdsOrder: true,
          school: false,
        },
      },
    ]);
    expect(r.queryByTestId("registration-address-hidden")).not.toBeNull();

    await press(r, `registration-show-${guardianId(1)}`);
    expect(calls).toHaveLength(1);
    await press(r, "registration-show-confirm");
    expect(calls.at(-1)?.method).toBe("DELETE");
    expect(r.queryByTestId("registration-address-hidden")).toBeNull();
  });

  it("an admin who is the child's guardian is refused", async () => {
    const r = await open(api({ refuse: [403, "own_child"] }).a);
    await press(r, `registration-hide-${guardianId(1)}`);
    await press(r, "registration-hide-holds");
    await press(r, "registration-hide-date");
    await press(r, "registration-hide-date-done");
    await press(r, "registration-hide-save");
    expect(r.queryByTestId("registration-hide-error")).not.toBeNull();
  });

  it("an admin it is hidden from is told which club to ask", async () => {
    const r = await open(
      api({
        details: { ...SHARED, hidden: ["address"], hiddenBy: ["Wimberley"], given: ["health"] },
      }).a,
    );
    expect(
      within(r.byTestId("registration-answer-address")).queryByText(/Wimberley/),
    ).not.toBeNull();
  });

  it("keeps the signed waivers in reach after the details have closed (049)", async () => {
    const closed = { openPrivate: false, hideAddress: false };
    const reads = await open(api({ details: null, can: { ...closed, seeWaivers: true } }).a);
    expect(reads.queryByTestId("registration-waivers")).not.toBeNull();
    const not = await open(api({ details: null, can: { ...closed, seeWaivers: false } }).a);
    expect(not.queryByTestId("registration-waivers")).toBeNull();
  });

  it("another club's mark has no Stop, and no permission means no buttons", async () => {
    const other = { ...MARK, mine: false, orderDate: null, setAt: null, setByName: null };
    const r = await open(api({ details: { ...SHARED, hiddenFrom: [other] } }).a);
    expect(r.queryByTestId("registration-address-hidden")).not.toBeNull();
    expect(r.queryByTestId(`registration-show-${guardianId(1)}`)).toBeNull();
    const none = await open(api({ can: { openPrivate: false, hideAddress: false } }).a);
    expect(none.queryByTestId(`registration-hide-${guardianId(0)}`)).toBeNull();
    expect(none.queryByTestId("registration-private-open")).toBeNull();
  });
});

itIsAccessibleLargest("[047]", "a registration with shared answers", async (v) =>
  open(api({ details: { ...SHARED, hiddenFrom: [MARK] } }).a, v),
);
