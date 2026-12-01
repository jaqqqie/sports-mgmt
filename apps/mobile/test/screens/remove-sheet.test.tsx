/**
 * T061 [US3] Remove a guardian: `@/app/(tabs)/kids/[childId]/remove`, params `{ childId, guardianshipId }`
 * (a sheet over the child profile). US3-1, FR-014, FR-021, 404 handling announces loss of access.
 * Navigation contract has no row for it (SI-6 covers other views); focus goes to the heading `remove-heading`.
 * Test ids: remove-heading, remove-sentence, remove-confirm, remove-cancel, remove-error.
 */
import { describe, expect, it } from "@jest/globals";
import Remove from "@/app/(tabs)/kids/[childId]/remove";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const path = `/v1/children/${ID.c1}/guardians/${ID.gBobC1}/remove`;
const world = () => newApi({ me: aliceMe, children: [c1AsAlice()] });
const open = (a = world(), extra = {}) =>
  renderApp(<Remove />, {
    api: a,
    params: { childId: ID.c1, guardianshipId: ID.gBobC1 },
    ...extra,
  });

describe("[US3-1] confirming a removal", () => {
  it("focuses the heading and names who is being removed and what happens to them", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("remove-heading");
    expect(allText(r)).toContain("Bob Rivera");
    expect(JSON.stringify(r.byTestId("remove-sentence").children)).toMatch(/lose access/i);
  });

  it("Remove calls the service for that guardianship and returns to the child profile", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "remove-confirm");
    expect(a.callsTo("POST", path).length).toBe(1);
    expect(
      r.router.wentBack() || new RegExp(`/kids/${ID.c1}$`).test(r.router.lastHref() ?? ""),
    ).toBe(true);
  });

  it("Cancel removes nobody", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "remove-cancel");
    expect(a.callsTo("POST", /remove$/)).toEqual([]);
    expect(r.router.wentBack()).toBe(true);
  });
});

describe("errors", () => {
  it.each([
    ["403 not_managing (role handed off meanwhile)", { status: 403, code: "not_managing" }],
    [
      "409 not_eligible_target (self or the managing guardian)",
      { status: 409, code: "not_eligible_target" },
    ],
  ] as const)("%s shows an error and stays", async (_n, failure) => {
    const a = world();
    a.fail("POST", path, failure);
    const r = await open(a);
    await press(r, "remove-confirm");
    expect(r.queryByTestId("remove-error")).not.toBeNull();
    expect(r.router.lastHref()).toBeNull();
  });

  it("[FR-021] 404 (access to the child lost): Kids and an announcement of the loss", async () => {
    const a = world();
    a.fail("POST", path, { status: 404, code: "not_found" });
    const r = await open(a);
    await press(r, "remove-confirm");
    expect(r.router.lastHref()).toMatch(/\/kids$/);
    expect(r.announcements.join(" ")).toMatch(/You no longer have access to Sam/);
  });

  it("offline: banner, nothing removed", async () => {
    const a = world();
    const r = await open(a);
    a.setOffline(true);
    await press(r, "remove-confirm");
    expect(JSON.stringify(r.view.toJSON())).toMatch(/offline/i);
  });
});

itIsAccessible("[FR-030]", "remove sheet", (v) => open(world(), v));
