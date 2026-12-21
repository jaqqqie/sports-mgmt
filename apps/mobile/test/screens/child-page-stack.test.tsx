/**
 * [018 navigation contract, SC-003, D3, D6, FR-010] The child page's exits that close or replace a page, run through the stack model
 * (`stack-sim.ts`): the switcher swaps the child in place (no entry: Back still goes to the Family list), Leave from More options pops to
 * the Family list, a managing guardian who must hand off with several others goes back to the child page, and a Team chat room lost
 * while open lands on the Family list with the chat sentence shown there.
 */
import { describe, expect, it } from "@jest/globals";
import ChildProfile from "@/app/(tabs)/kids/[childId]/index";
import ChildMoreOptions from "@/app/(tabs)/kids/[childId]/more";
import FamilyChatRoom from "@/app/(tabs)/kids/chat/[teamId]";
import ScheduleChatRoom from "@/app/(tabs)/schedule/chat/[teamId]";
import { getGoneNotice, setGoneNotice } from "@/features/admin/goneNotice";
import { newApi, press } from "../_support";
import { CH, chatPost, navyChat, roomRow } from "../fake-api/chat";
import { harness } from "../fake-api/harness";
import { registrationApi } from "../fake-api/registrations";
import { schedulesOn } from "../fake-api/schedules";
import { aliceMe, c1AsAlice, c1AsBob, c2AsAlice, ID } from "../fixtures";
import { renderApp } from "../render";
import { applyNav } from "../stack-sim";

const KIDS = "/(tabs)/kids";
const A = `${KIDS}/${ID.c1}`;
const MORE = `${A}/more`;
const BACK = { method: "back", href: null } as const;
const LOST = "You're no longer in this team's chat.";
type Rendered = Awaited<ReturnType<typeof renderApp>>;
const calls = (r: Rendered) => [...r.router.calls];

describe("[SC-003, D3] the switcher", () => {
  it("[kids, kids/A] + tap B -> setParams only, the stack stays [kids, kids/A→B]; Back -> [kids]", async () => {
    // Every child read answers (a 404 on any of them is "lost the child", which goes to the Family list itself).
    const api = schedulesOn(
      registrationApi(
        { me: aliceMe, children: [c1AsAlice(), c2AsAlice()] as never },
        { childItems: { [ID.c1]: [] } },
      ),
      { guardian: { childId: ID.c1, firstName: "Sam", items: [] } },
    );
    const r = await renderApp(<ChildProfile />, { api, params: { childId: ID.c1 } });
    await press(r, `child-switch-${ID.c2}`);
    expect(harness.setParams).toEqual([{ childId: ID.c2, registered: "" }]);
    const after = applyNav([KIDS, A], calls(r));
    expect(after).toEqual([KIDS, A]); // no push, replace or navigate: the route stays, its params change
    expect(applyNav(after, [BACK])).toEqual([KIDS]);
  });
});

describe("[D6] Leave from More options", () => {
  it("[kids, kids/A, kids/A/more] + Leave -> dismissTo(kids) -> [kids]", async () => {
    const r = await renderApp(<ChildMoreOptions />, {
      api: newApi({ me: aliceMe, children: [c1AsBob()] }),
      params: { childId: ID.c1 },
    });
    await press(r, "child-leave");
    await press(r, "leave-confirm");
    expect(applyNav([KIDS, A, MORE], calls(r))).toEqual([KIDS]);
  });

  it("[kids, kids/A, kids/A/more] + must hand off with several guardians -> back() -> [kids, kids/A], the sentence announced", async () => {
    const carla = {
      ...c1AsAlice().guardians[1],
      guardianshipId: "93333333-0000-4000-8000-0000000000c1",
      adultId: "a3333333-0000-4000-8000-0000000000c1",
      firstName: "Carla",
    } as ReturnType<typeof c1AsAlice>["guardians"][number];
    const several = c1AsAlice({ guardians: [...c1AsAlice().guardians, carla] });
    const r = await renderApp(<ChildMoreOptions />, {
      api: newApi({ me: aliceMe, children: [several] }),
      params: { childId: ID.c1 },
    });
    await press(r, "child-leave");
    await press(r, "leave-go-handoff");
    expect(applyNav([KIDS, A, MORE], calls(r))).toEqual([KIDS, A]);
    expect(r.announcements.join(" ")).toContain("Choose who becomes the managing guardian");
  });
});

describe("[FR-010] Team chat opened from the child page, then lost", () => {
  it("[kids, kids/A, kids/chat/T] -> 404 -> [kids]; the sentence is announced and shown on the Family list", async () => {
    setGoneNotice(null);
    const api = navyChat(newApi({ me: aliceMe }), [chatPost({ n: 1, text: "Practice moves" })]);
    api.chat.list = { active: [roomRow()], archived: [] };
    api.chat.setAccess(CH.navy, "gone");
    const room = await renderApp(<FamilyChatRoom />, { api, params: { teamId: CH.navy } });
    expect(applyNav([KIDS, A, `${KIDS}/chat/${CH.navy}`], calls(room))).toEqual([KIDS]);
    expect(room.announcements).toContain(LOST);
    expect(getGoneNotice()).toBe(LOST);
    setGoneNotice(null);
  });
});

describe("[030] a team's room opened from the event sheet over Schedule, then lost", () => {
  it("[schedule, sheet, schedule/chat/T] -> 404 -> [schedule]: the Schedule tab keeps its root and no sheet is left", async () => {
    const SCHEDULE = "/(tabs)/schedule";
    const api = navyChat(newApi({ me: aliceMe }), [chatPost({ n: 1, text: "Practice moves" })]);
    api.chat.list = { active: [roomRow()], archived: [] };
    api.chat.setAccess(CH.navy, "gone");
    const room = await renderApp(<ScheduleChatRoom />, { api, params: { teamId: CH.navy } });
    const sheet = `${SCHEDULE}/kids/${ID.c1}/teams/${CH.navy}/events/e1`;
    expect(applyNav([SCHEDULE, sheet, `${SCHEDULE}/chat/${CH.navy}`], calls(room))).toEqual([
      SCHEDULE,
    ]);
    expect(room.announcements).toContain(LOST);
  });
});
