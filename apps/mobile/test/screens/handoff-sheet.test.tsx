/**
 * T061 [US3] Hand off the managing role: `@/app/(tabs)/kids/[childId]/hand-off`, params
 * `{ childId, guardianshipId }` (the target). US3-3, FR-022, FR-014.
 * Test ids: handoff-heading, handoff-sentence, handoff-confirm, handoff-cancel, handoff-error.
 */
import { describe, expect, it } from "@jest/globals";
import HandOff from "@/app/(tabs)/kids/[childId]/hand-off";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, c1AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const path = `/v1/children/${ID.c1}/hand-off`;
const world = () => newApi({ me: aliceMe, children: [c1AsAlice()] });
const open = (a = world(), extra = {}) =>
  renderApp(<HandOff />, {
    api: a,
    params: { childId: ID.c1, guardianshipId: ID.gBobC1 },
    ...extra,
  });

describe("[US3-3] handing off", () => {
  it("focuses the heading; says who becomes managing and that you stay a guardian without the controls", async () => {
    const r = await open();
    expect(r.focus.testID()).toBe("handoff-heading");
    expect(allText(r)).toContain("Bob Rivera");
    const s = JSON.stringify(r.byTestId("handoff-sentence").children);
    expect(s).toMatch(/managing/i);
    expect(s).toMatch(/remain|stay|keep/i);
  });

  it("Confirm sends the target guardianship and returns to the child profile", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "handoff-confirm");
    expect(a.callsTo("POST", path)[0]?.body).toEqual({ toGuardianshipId: ID.gBobC1 });
    expect(
      r.router.wentBack() || new RegExp(`/kids/${ID.c1}$`).test(r.router.lastHref() ?? ""),
    ).toBe(true);
  });

  it("Cancel hands off nothing", async () => {
    const a = world();
    const r = await open(a);
    await press(r, "handoff-cancel");
    expect(a.callsTo("POST", path)).toEqual([]);
  });

  it.each([
    ["403 not_managing", { status: 403, code: "not_managing" }],
    ["409 not_eligible_target", { status: 409, code: "not_eligible_target" }],
  ] as const)("%s shows an error and stays", async (_n, failure) => {
    const a = world();
    a.fail("POST", path, failure);
    const r = await open(a);
    await press(r, "handoff-confirm");
    expect(r.queryByTestId("handoff-error")).not.toBeNull();
    expect(r.router.lastHref()).toBeNull();
  });

  it("[FR-021] 404: Kids and an announcement of the loss", async () => {
    const a = world();
    a.fail("POST", path, { status: 404, code: "not_found" });
    const r = await open(a);
    await press(r, "handoff-confirm");
    expect(r.router.lastHref()).toMatch(/\/kids$/);
    expect(r.announcements.join(" ")).toMatch(/You no longer have access to Sam/);
  });
});

itIsAccessible("[FR-030]", "hand-off sheet", (v) => open(world(), v));
