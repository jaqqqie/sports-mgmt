/**
 * 015 [FR-002] [FR-011] Leaving controls that switch tab, run through the stack model (`stack-sim.ts`): `router.navigate` to a tab root
 * PUSHES a second copy when that tab's stack is deeper than its root (NAVIGATE only takes over a top route of the same name), so each
 * of these is navigate then `dismissAll`, and must end with the target tab at its root and no duplicate:
 *  - Home: Full schedule -> Schedule root; All chats -> Chat root; Add a child -> Family root, then Add child over it;
 *  - a lost org or league (`handleGone`) and leaving as an admin (the admin's own page) -> Home root.
 * Each case starts with the target tab's stack left deep (a page open in it) and applies the recorded calls to it.
 */
import { describe, expect, it } from "@jest/globals";
import { QueryClient } from "@tanstack/react-query";
import { userEvent } from "@testing-library/react-native";
import Detail from "@/app/(tabs)/admin/[orgId]/admins/[membershipId]";
import Home from "@/app/(tabs)/home/index";
import { setGoneNotice } from "@/features/admin/goneNotice";
import { handleGone } from "@/features/admin/handleGone";
import { freezeToday, newApi, press } from "../_support";
import { AID, adminWorld, chargers } from "../admin-fixtures";
import { CH, TODAY as CHAT_TODAY, roomRow, stamp } from "../fake-api/chat";
import { renderApp } from "../render";
import { FAM, famApi } from "../schedules-support";
import { applyNav } from "../stack-sim";

freezeToday(FAM.today);

const HOME = "/(tabs)/home";
const SCHEDULE = "/(tabs)/schedule";
const CHAT = "/(tabs)/chat";
const KIDS = "/(tabs)/kids";
const calls = (r: {
  router: { calls: ReadonlyArray<{ method: string; href: string | null }> };
}) => [...r.router.calls];

describe("[FR-002] switching tab ends at the target's root, never a second copy", () => {
  it("Full schedule: a Schedule stack left on an event page ends at [schedule]", async () => {
    const r = await renderApp(<Home />, { api: famApi() });
    await press(r, "home-full-schedule");
    const left = [SCHEDULE, `${SCHEDULE}/kids/${FAM.ava}/teams/${FAM.hawks}/events/e1`];
    expect(applyNav(left, calls(r))).toEqual([SCHEDULE]);
  });

  it("All chats: a Chat stack left in a room ends at [chat]", async () => {
    const api = famApi({
      badge: { showTab: true, unread: 1, mention: false },
      rooms: [
        roomRow({
          teamId: CH.navy,
          teamName: "Hawks 10U",
          unread: 1,
          lastPost: {
            senderName: "Coach Dana",
            removed: false,
            preview: "Hi",
            ...stamp(CHAT_TODAY, "16:12"),
          },
        }),
      ],
    });
    const r = await renderApp(<Home />, { api });
    await press(r, "home-all-chats");
    const left = [CHAT, `${CHAT}/${CH.navy}`];
    expect(applyNav(left, calls(r))).toEqual([CHAT]);
  });

  it("Add a child: a Family stack left on a child ends at [kids, kids/add]", async () => {
    const r = await renderApp(<Home />, { api: famApi({ children: false, events: [] }) });
    await userEvent.press(r.view.getByRole("button", { name: "Add a child" }));
    await r.settle();
    const left = [KIDS, `${KIDS}/${FAM.ava}`];
    expect(applyNav(left, calls(r))).toEqual([KIDS, `${KIDS}/add`]);
  });

  it("a lost org or league (handleGone): Home, left on a pushed page, ends at its root", async () => {
    const r = await renderApp(<Home />, { api: famApi() });
    handleGone(new QueryClient(), {
      id: AID.org1,
      knownName: "Chargers",
      message: (n) => `You no longer have access to ${n ?? "this organization"}.`,
      dropKey: ["org", AID.org1],
      refresh: [],
    });
    const homeDeep = [HOME, `${HOME}/activity`, `${HOME}/activity/n1`];
    expect(applyNav(homeDeep, calls(r))).toEqual([HOME]);
    setGoneNotice(null);
  });

  it("leaving as an admin: Home ends at its root", async () => {
    const a = newApi(adminWorld([chargers()]));
    const r = await renderApp(<Detail />, {
      api: a,
      params: { orgId: AID.org1, membershipId: AID.mAlice },
    });
    await press(r, "admin-detail-leave");
    await press(r, "admin-detail-leave-confirm");
    const homeDeep = [HOME, `${HOME}/account`];
    expect(applyNav(homeDeep, calls(r))).toEqual([HOME]);
  });
});
