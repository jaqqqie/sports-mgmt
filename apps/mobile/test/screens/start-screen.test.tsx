/**
 * 051 A2-A3: the start screen's states, one create per form however often it is tried, admin mode at once, and where the stack is
 * left from each way in (first sign-in, Account).
 */
import { describe, expect, it } from "@jest/globals";
import OnboardingStart from "@/app/(onboarding)/start";
import AccountStart from "@/app/(tabs)/home/account/start";
import { fill, itIsAccessibleLargest, newApi, press } from "../_support";
import { createFakeDevice, renderApp } from "../render";
import { applyNav } from "../stack-sim";

const KEY = "startIntent.00000000-0000-4000-8000-0000000000a1";
const HOME = "/(tabs)/home";
const ids = (api: ReturnType<typeof newApi>, path: string) =>
  api.callsTo("POST", path).map((c) => (c.body as { id: string }).id);

describe("[A2] creating", () => {
  it("needs a name", async () => {
    const api = newApi();
    const r = await renderApp(<AccountStart />, { api });
    await press(r, "start-create");
    expect(r.queryByTestId("start-name-error")).not.toBeNull();
    expect(api.callsTo("POST", "/v1/admin/orgs")).toHaveLength(0);
  });

  it("a lost answer and another try send the same id", async () => {
    const api = newApi();
    api.fail("POST", "/v1/admin/orgs", "network");
    const r = await renderApp(<AccountStart />, { api });
    await fill(r, "start-name", "Comets");
    await press(r, "start-create");
    expect(r.router.calls).toHaveLength(0);
    // it may have been made: nothing can be changed that the next try would not send
    expect(r.byTestId("start-name").props.editable).toBe(false);
    expect(r.byTestId("start-kind-league").props.accessibilityState?.disabled).toBe(true);
    await press(r, "start-create");
    const sent = ids(api, "/v1/admin/orgs");
    expect(sent).toHaveLength(2);
    expect(sent[1]).toBe(sent[0]);
  });

  it("the limit of three waiting is said, and nothing is left", async () => {
    const api = newApi();
    api.fail("POST", "/v1/admin/orgs", { status: 409, code: "waiting_limit" });
    const r = await renderApp(<AccountStart />, { api });
    await fill(r, "start-name", "Comets");
    await press(r, "start-create");
    expect(r.queryByTestId("start-error")).not.toBeNull();
    expect(r.router.calls).toHaveLength(0);
    // a refusal made nothing: the form can be changed
    expect(r.byTestId("start-name").props.editable).not.toBe(false);
  });
});

describe("[A3, A4] where it lands", () => {
  it("from Account, a club: Home's stack is left at Home and the season wizard opens in admin mode", async () => {
    const api = newApi();
    const r = await renderApp(<AccountStart />, { api });
    await fill(r, "start-name", "Comets");
    await press(r, "start-create");
    const id = ids(api, "/v1/admin/orgs")[0];
    expect(r.router.calls.map((c) => c.method)).toEqual(["dismissTo", "push"]);
    expect(r.router.calls[1]?.withAnchor).toBe(true);
    const home = applyNav(
      [HOME, `${HOME}/account`, `${HOME}/account/start`],
      r.router.calls.slice(0, 1),
    );
    expect(home).toEqual([HOME]);
    expect(r.router.calls[1]?.href).toContain(`/admin/${id}/seasons/new`);
    expect(api.callsTo("GET", "/v1/admin/orgs").length).toBeGreaterThan(0);
  });

  it("from first sign-in, a league: the form is replaced by 'Add your clubs' and the question is over", async () => {
    const device = createFakeDevice();
    device.secureStore.set(KEY, "create");
    const api = newApi();
    const r = await renderApp(<OnboardingStart />, { api, device });
    await press(r, "start-kind-league");
    await fill(r, "start-name", "River League");
    await press(r, "start-create");
    const id = ids(api, "/v1/admin/leagues")[0];
    expect(r.router.calls.map((c) => c.method)).toEqual(["replace"]);
    expect(r.router.calls[0]?.withAnchor).toBe(true);
    const stack = applyNav(["/(onboarding)/start"], r.router.calls);
    expect(stack).toHaveLength(1);
    expect(stack[0]).toContain(`/admin/league/${id}/add-clubs`);
    expect(device.secureStore.get(KEY)).toBeNull();
  });

  it("admin mode still opens when `me` can't be read again", async () => {
    const api = newApi();
    const r = await renderApp(<AccountStart />, { api });
    api.fail("GET", "/v1/me", "network", 5);
    await fill(r, "start-name", "Comets");
    await press(r, "start-create");
    expect(r.router.lastHref()).toContain("/seasons/new");
  });

  it("'Not now' at first sign-in goes Home for good", async () => {
    const device = createFakeDevice();
    device.secureStore.set(KEY, "create");
    const r = await renderApp(<OnboardingStart />, { device });
    await press(r, "start-not-now");
    expect(device.secureStore.get(KEY)).toBeNull();
    expect(r.router.lastHref()).toBe(HOME);
  });
});

itIsAccessibleLargest("[A2]", "start a league or club", (v) =>
  renderApp(<AccountStart />, { ...v, api: newApi() }),
);
