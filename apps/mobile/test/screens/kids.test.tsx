/**
 * T039 [US1] Kids (home) tab root: `@/app/(tabs)/kids/index`.
 * US1-5 (child on the home list), FR-031 (row "Kids (home)": focus the screen title), FR-021/SC-003
 * (a lost child disappears the next time the screen loads, incl. app foreground), FR-005 (401 ->
 * local sign-out), edge "No connection". Scroll restore and tab re-press are Maestro-only.
 */
import { describe, expect, it } from "@jest/globals";
import { childColors } from "@sm/theme";
import Kids from "@/app/(tabs)/kids/index";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { itIsAccessible, newApi, press, styleOf } from "../_support";
import { aliceMe, c1AsAlice, c1AsBob, c2AsAlice, ID } from "../fixtures";
import { createFakeDevice, renderApp } from "../render";
import { findAll } from "../schedules-support";

const aliceApi = () => newApi({ me: aliceMe, children: [c1AsAlice(), c2AsAlice()] });

describe("[FR-031] Kids: initial focus", () => {
  it("focuses the screen title", async () => {
    const r = await renderApp(<Kids />, { api: aliceApi() });
    expect(r.focus.testID()).toBe("kids-title");
  });
});

describe("[US1-5] the home list", () => {
  it("lists each child the caller guards, by name, as a button", async () => {
    const r = await renderApp(<Kids />, { api: aliceApi() });
    expect(r.view.getByRole("button", { name: /Sam Rivera/ })).toBeTruthy();
    expect(r.view.getByRole("button", { name: /Maya Rivera/ })).toBeTruthy();
  });

  it("[FR-033] [SC-004] the split household: Bob guards Sam only, so Maya is not listed for him", async () => {
    const r = await renderApp(<Kids />, { api: newApi({ me: aliceMe, children: [c1AsBob()] }) });
    expect(r.queryByTestId(`kid-row-${ID.c1}`)).not.toBeNull();
    expect(r.queryByTestId(`kid-row-${ID.c2}`)).toBeNull();
    expect(JSON.stringify(r.view.toJSON())).not.toContain("Maya");
  });

  it("[027 A3] each row wears its child's colour by the order they were added, next to the name", async () => {
    const r = await renderApp(<Kids />, { api: aliceApi() });
    const markOf = (id: string) =>
      findAll(r.byTestId(`kid-row-${id}`), (n) => styleOf(n as never).borderRadius === 9999).map(
        (n) => styleOf(n as never).backgroundColor,
      );
    expect(markOf(ID.c1)).toContain(childColors[0]);
    expect(markOf(ID.c2)).toContain(childColors[1]);
  });

  it("tapping a child opens that child's profile in the Kids tab", async () => {
    const r = await renderApp(<Kids />, { api: aliceApi() });
    await press(r, `kid-row-${ID.c1}`);
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}$`));
  });

  it("'Add a child' opens the add screen, with or without children", async () => {
    for (const children of [[c1AsAlice()], []]) {
      const r = await renderApp(<Kids />, { api: newApi({ me: aliceMe, children }) });
      await press(r, "kids-add");
      expect(r.router.lastHref()).toMatch(/\/kids\/add$/);
    }
  });

  it("no children: an empty state that invites adding one", async () => {
    const r = await renderApp(<Kids />, { api: newApi({ me: aliceMe, children: [] }) });
    expect(r.queryByTestId("kids-empty")).not.toBeNull();
  });
});

describe("[SC-003] [FR-021] losing a child", () => {
  it("a child removed meanwhile disappears when the app comes back to the foreground", async () => {
    const api = aliceApi();
    const device = createFakeDevice();
    const r = await renderApp(<Kids />, { api, device });
    expect(r.queryByTestId(`kid-row-${ID.c1}`)).not.toBeNull();
    api.seed({ children: [c2AsAlice()] });
    device.appState.emit("background");
    device.appState.emit("active");
    await r.settle();
    expect(r.queryByTestId(`kid-row-${ID.c1}`)).toBeNull();
    expect(r.queryByTestId(`kid-row-${ID.c2}`)).not.toBeNull();
  });
});

describe("errors and offline", () => {
  it("no connection: offline banner with Retry; Retry after reconnecting shows the list", async () => {
    const api = aliceApi();
    api.setOffline(true);
    const r = await renderApp(<Kids />, { api });
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
    expect(r.queryByTestId(`kid-row-${ID.c1}`)).toBeNull();
    api.setOffline(false);
    await press(r, "banner-retry");
    expect(r.queryByTestId(`kid-row-${ID.c1}`)).not.toBeNull();
  });

  it("[FR-005] a 401 (session ended) signs out on this phone and goes to sign-in", async () => {
    const api = aliceApi();
    api.fail("GET", "/v1/children", { status: 401, code: "unauthenticated" }, Infinity);
    const r = await renderApp(<Kids />, { api });
    expect(api.auth.signOuts).toContain("local");
    expect(r.router.lastHref()).toMatch(/sign-in/);
  });
});

itIsAccessible("[FR-030]", "kids", (v) => renderApp(<Kids />, { ...v, api: aliceApi() }));

describe("[002 nav] removed from an org elsewhere", () => {
  it("shows the no-longer-an-admin message as text on Kids", async () => {
    setGoneNotice("You're no longer an admin of Chargers.");
    const r = await renderApp(<Kids />, { api: aliceApi() });
    expect(JSON.stringify(r.view.toJSON())).toContain("You're no longer an admin of Chargers.");
    setGoneNotice(null);
  });
});
