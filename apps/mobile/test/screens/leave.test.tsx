/**
 * T061 [US3] Leave action: `LeaveAction` in `@/features/guardians/LeaveAction` (named export, prop
 * `child: ChildDetail`; rendered by the child profile, tasks T066). US3-4, US3-5, US3-6.
 * Renders `child-leave` when the child has 2+ guardians (so the managing guardian can find out they must
 * hand off first, US3-5); nothing for a sole guardian (US3-6: removal refused, nothing to offer).
 * Dialog ids: leave-dialog, leave-confirm, leave-cancel; managing message `leave-handoff-first` with
 * `leave-go-handoff`.
 */
import { describe, expect, it } from "@jest/globals";
import { LeaveAction } from "@/features/guardians/LeaveAction";
import { allText, itIsAccessible, newApi, press } from "../_support";
import { aliceMe, c1AsAlice, c1AsBob, c2AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const leavePath = `/v1/children/${ID.c1}/leave`;
const open = (child = c1AsBob(), api = newApi({ me: aliceMe, children: [child] }), extra = {}) =>
  renderApp(<LeaveAction child={child} />, { api, ...extra });

describe("[US3-4] a non-managing guardian leaves", () => {
  it("asks first, naming the child; Leave calls the service and goes to Home", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsBob()] });
    const r = await open(c1AsBob(), a);
    await press(r, "child-leave");
    expect(r.queryByTestId("leave-dialog")).not.toBeNull();
    expect(allText(r)).toContain("Sam");
    expect(a.callsTo("POST", leavePath)).toEqual([]); // not until confirmed
    await press(r, "leave-confirm");
    expect(a.callsTo("POST", leavePath).length).toBe(1);
    expect(r.router.lastHref()).toMatch(/\/kids$/);
  });

  it("Cancel keeps access and sends nothing", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsBob()] });
    const r = await open(c1AsBob(), a);
    await press(r, "child-leave");
    await press(r, "leave-cancel");
    expect(a.callsTo("POST", leavePath)).toEqual([]);
    expect(r.queryByTestId("leave-dialog")).toBeNull();
  });

  it("a failure is shown and the user stays", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsBob()] });
    a.fail("POST", leavePath, { status: 500, code: "internal" });
    const r = await open(c1AsBob(), a);
    await press(r, "child-leave");
    await press(r, "leave-confirm");
    expect(r.router.lastHref()).toBeNull();
    expect(r.queryByTestId("leave-error")).not.toBeNull();
  });
});

describe("[US3-5] the managing guardian must hand off first", () => {
  it("tapping Leave explains it and points to hand-off; the child is not left", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsAlice()] });
    const r = await open(c1AsAlice(), a);
    await press(r, "child-leave");
    expect(JSON.stringify(r.byTestId("leave-handoff-first").children)).toMatch(/hand off/i);
    expect(r.router.lastHref()).toBeNull();
    await press(r, "leave-go-handoff");
    expect(r.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/hand-off|/kids/${ID.c1}$`));
  });

  it("a 409 must_hand_off_first from the service (state changed) shows the same message", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsBob()] });
    a.fail("POST", leavePath, { status: 409, code: "must_hand_off_first" });
    const r = await open(c1AsBob(), a); // the phone still thinks Bob is not managing
    await press(r, "child-leave");
    await press(r, "leave-confirm");
    expect(r.queryByTestId("leave-handoff-first")).not.toBeNull();
  });
});

describe("[US3-6] a sole guardian", () => {
  it("is not offered Leave at all", async () => {
    const r = await open(c2AsAlice());
    expect(r.queryByTestId("child-leave")).toBeNull();
  });
});

describe("[US3-4] the button follows the service's can flags", () => {
  it("is not offered when `can` allows neither leaving nor handing off, whatever the guardian count", async () => {
    const r = await open(c1AsBob({ can: { ...c1AsBob().can, leave: false, handOff: false } }));
    expect(r.queryByTestId("child-leave")).toBeNull();
  });

  it("a managing guardian who can hand off sees it and is told to hand off first", async () => {
    const r = await open(c1AsAlice());
    await press(r, "child-leave");
    expect(r.queryByTestId("leave-handoff-first")).not.toBeNull();
    expect(r.queryByTestId("leave-dialog")).toBeNull();
  });
});

describe("[018 D6] exits from More options (two pages above the Family list)", () => {
  it("leaving pops to the Family list (`dismissTo`, not a `navigate` that would push a second list) and says so", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsBob()] });
    const r = await open(c1AsBob(), a);
    await press(r, "child-leave");
    await press(r, "leave-confirm");
    const last = r.router.calls.at(-1);
    expect(last?.method).toBe("dismissTo");
    expect(last?.href).toBe("/(tabs)/kids");
    expect(r.announcements.join(" ")).toContain("You left Sam");
  });

  it("a managing guardian with several others: 'Hand off' goes back to the child page's guardian list and says to choose there; with one other, it opens the hand-off sheet", async () => {
    const carla = {
      ...c1AsAlice().guardians[1],
      guardianshipId: "93333333-0000-4000-8000-0000000000c1",
      adultId: "a3333333-0000-4000-8000-0000000000c1",
      firstName: "Carla",
    } as ReturnType<typeof c1AsAlice>["guardians"][number];
    const several = c1AsAlice({ guardians: [...c1AsAlice().guardians, carla] });
    const r = await open(several, newApi({ me: aliceMe, children: [several] }));
    await press(r, "child-leave");
    await press(r, "leave-go-handoff");
    expect(r.router.calls.at(-1)?.method).toBe("back");
    expect(r.announcements.join(" ")).toContain(
      "Choose who becomes the managing guardian from the guardian list",
    );
    const one = await open(c1AsAlice());
    await press(one, "child-leave");
    await press(one, "leave-go-handoff");
    expect(one.router.lastHref()).toMatch(new RegExp(`/kids/${ID.c1}/hand-off`));
    expect(one.router.calls.some((c) => c.method === "back")).toBe(false);
  });
});

itIsAccessible("[FR-030]", "leave action", (v) => open(c1AsBob(), undefined, v));
