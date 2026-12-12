/**
 * [018 US1 AS-10, FR-009, FR-013] More options (`@/app/(tabs)/kids/[childId]/more`, params `{ childId }`): heading "More options" (focused when
 * opened), an Activity row opening today's full Activity page for the child (focus back on the row after Back), and today's Leave as guardian
 * with its rules (`can.*`; leave.test.tsx holds the exits). Ids: child-more-heading, child-more-activity, child-leave, leave-*.
 */
import { describe, expect, it } from "@jest/globals";
import ChildMoreOptions from "@/app/(tabs)/kids/[childId]/more";
import { itIsAccessible, LARGEST_TEXT, newApi, press, textOf } from "../_support";
import { harness } from "../fake-api/harness";
import { aliceMe, c1AsAlice, c1AsBob, c2AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";

const open = (child = c1AsBob(), extra = {}) =>
  renderApp(<ChildMoreOptions />, {
    api: newApi({ me: aliceMe, children: [child] }),
    params: { childId: child.id },
    ...extra,
  });

describe("[AS-10, FR-009] More options", () => {
  it("is titled and headed 'More options', and the heading takes focus when it opens", async () => {
    const r = await open();
    expect(textOf(r.byTestId("child-more-heading"))).toBe("More options");
    expect(harness.title).toBe("More options");
    expect(r.focus.testID()).toBe("child-more-heading");
  });

  it("Activity opens the child's full Activity page; Back returns focus to the Activity row", async () => {
    const r = await open();
    await press(r, "child-more-activity");
    expect(r.router.lastHref()).toBe(`/(tabs)/kids/${ID.c1}/activity`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("child-more-activity");
  });

  it("Leave as guardian follows `can.*`: a guardian and a managing guardian with others see it, a sole guardian does not", async () => {
    expect((await open(c1AsBob())).queryByTestId("child-leave")).not.toBeNull();
    expect((await open(c1AsAlice())).queryByTestId("child-leave")).not.toBeNull();
    const sole = await open(c2AsAlice());
    expect(sole.queryByTestId("child-leave")).toBeNull();
    expect(sole.queryByTestId("child-more-activity")).not.toBeNull();
  });

  it("[US3-4] a guardian leaves from here: asked first, then the Family list", async () => {
    const r = await open(c1AsBob());
    await press(r, "child-leave");
    await press(r, "leave-confirm");
    expect(r.router.lastHref()).toBe("/(tabs)/kids");
  });
});

itIsAccessible("[FR-013]", "More options (guardian)", (v) => open(c1AsBob(), v), {
  fontScale: LARGEST_TEXT,
});
