/**
 * 012 navigation-stack and focus tests (plan "Navigation-stack tests" 1 to 12), written with `stack-sim.ts`: the jest router mock only
 * records calls, so each test feeds the recorded calls through `applyNav` and checks the whole stack; focus is read after `nav.refocus()`
 * (the focus-effect hooks run again, as coming back by Back does). Each screen that closes or replaces itself, in every way it can be
 * reached; Back must never land on a stale or removed page. The Back bar's label is "Back" everywhere and these tests never assert a
 * label: only where Back goes and where focus lands. A route's name is its path with every id blanked (`routeName`).
 *
 *  1. [/chat] -> room T -> Back -> [/chat]; focus: T's row.
 *  2. Push: [/chat, /chat/open/P] -> the resolver's replace -> [/chat, /chat/T?at=P]; Back -> [/chat]; focus on that post.
 *  3. Push for a room I left: [/chat, /chat/open/P] -> dismissTo("/(tabs)/chat") -> [/chat], NOT [/chat, /chat] (F11); the sentence is announced.
 *  4. Room, header 404 -> [/chat]; "You're no longer in this team's chat." announced.
 *  5. Admin: [.../teams/T] -> Team chat -> [.../teams/T, .../teams/T/chat]; Back -> [.../teams/T]; focus: the Team chat row.
 *  6. Admin room -> Admin tab re-press -> [/admin]; the draft for T is still there on reopening.
 *  7. Activity -> report notice -> [/activity, /activity/chat-report/R]; Open in chat -> [..., /activity/chat-room/T]; Back -> [/activity, /activity/chat-report/R].
 *  8. Push for a report notice: [/activity, /activity/N?from=push] -> replace -> [/activity, /activity/chat-report/R].
 *  9. Report page, Close report -> the stack is unchanged; "Report closed." announced.
 * 10. Sheets (info, menu, reactions, remove, report) don't change the stack.
 * 11. Chat re-press from a room with a typed draft -> [/chat]; reopening T shows the draft.
 * 12. Activity-stack room 404 -> [/activity]; the sentence announced.
 * Cross-screen one-shots are read from the announcements of every screen rendered in the test (each `renderApp` has its own cache).
 */
import { beforeEach, describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import { fireEvent, userEvent } from "@testing-library/react-native";
import { setFocusObserver } from "@/a11y/focus";
import AdminRoom from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/chat";
import AdminTeamPage from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/index";
import ChatRoom from "@/app/(tabs)/chat/[teamId]";
import ChatIndex from "@/app/(tabs)/chat/index";
import Resolver from "@/app/(tabs)/chat/open/[postId]";
import ActivityNoticeDetail from "@/app/(tabs)/home/activity/[noticeId]";
import ReportPage from "@/app/(tabs)/home/activity/chat-report/[reportId]";
import ActivityRoom from "@/app/(tabs)/home/activity/chat-room/[teamId]";
import Activity from "@/app/(tabs)/home/activity/index";
import { clearDrafts, getDraft } from "@/features/chat/drafts";
import { newApi, press } from "../_support";
import { adminMe } from "../admin-fixtures";
import {
  CH,
  type ChatApi,
  chatOn,
  chatPost,
  navyChat,
  PEOPLE,
  PID,
  reportDetail,
  roomRow,
} from "../fake-api/chat";
import { rosterApi } from "../fake-api/rosters";
import { aliceMe, notice } from "../fixtures";
import { renderApp } from "../render";
import { ADMIN_TEAM, adminParams } from "../schedules-support";
import { applyNav } from "../stack-sim";

const ME = aliceMe.authUserId;
const LOST = "You're no longer in this team's chat.";
const CHAT = "/(tabs)/chat";
const ROOM = `${CHAT}/${CH.navy}`;
const ACTIVITY = "/(tabs)/home/activity";
const REPORT = `${ACTIVITY}/chat-report/${CH.report}`;
const ADMIN_ROOT = "/(tabs)/admin";
const BACK = { method: "back", href: null } as const;
const REPRESS = { method: "dismissAll", href: null } as const;
type Rendered = Awaited<ReturnType<typeof renderApp>>;
const calls = (r: Rendered) => [...r.router.calls];
const said = (...rs: Rendered[]) => rs.flatMap((r) => r.announcements);
/** A later `renderApp` takes over the focus observer, so a test that comes back to an earlier screen watches focus itself. */
const watchFocus = (): string[] => {
  const seen: string[] = [];
  setFocusObserver((node) => {
    const id = (node as { props?: { testID?: string } }).props?.testID;
    if (id) seen.push(id);
  });
  return seen;
};

beforeEach(clearDrafts);

const posts = () => [
  chatPost({ n: 1, text: "Practice moves" }),
  chatPost({ n: 2, sender: PEOPLE.kendra, text: "Bring water", time: "16:20" }),
];
const member = (extra: Parameters<typeof navyChat>[2] = {}): ChatApi => {
  const api = navyChat(newApi({ me: aliceMe }), posts(), extra);
  api.chat.list = { active: [roomRow()], archived: [] };
  return api;
};
const adminWorld = (): ChatApi => {
  const api = chatOn(rosterApi(), {
    badge: { showTab: true, unread: 0, mention: false },
    rooms: {
      [CH.navy]: {
        posts: posts(),
        header: {
          access: "moderator",
          me: { place: "org_moderator", tag: "Admin" },
          can: { post: true, moderate: true, mute: false },
        },
      },
    },
  });
  return api;
};
const reportNotice = (over: Partial<NoticeItem> = {}): NoticeItem =>
  notice({
    id: CH.notice,
    kind: "admin_chat_post_reported" as never,
    audience: "subject",
    childId: null,
    organizationId: CH.org,
    params: { orgName: "Boerne Youth Chargers", teamName: "3rd–4th Navy" } as never,
    target: { type: "chat_report", organizationId: CH.org, reportId: CH.report } as never,
    ...over,
  });
const reportApi = (): ChatApi => {
  const api = chatOn(newApi({ me: adminMe(1), notices: [reportNotice()] }), {
    reports: { [CH.report]: reportDetail() },
    rooms: {
      [CH.navy]: {
        posts: [
          ...posts(),
          chatPost({ n: 3, sender: PEOPLE.carlos, text: "Call me", can: { remove: true } }),
        ],
      },
    },
  });
  return api;
};
const reportParams = { reportId: CH.report, orgId: CH.org };

describe("[stack 1] Chat root -> room -> Back", () => {
  it("[/chat] -> room T -> Back -> [/chat]; focus returns to T's row", async () => {
    const api = member();
    const root = await renderApp(<ChatIndex />, { api });
    await userEvent.press(root.byTestId(`chat-room-row-${CH.navy}`));
    expect(calls(root).map((c) => c.href)).toEqual([ROOM]);
    const room = await renderApp(<ChatRoom />, { api, params: { teamId: CH.navy } });
    expect(applyNav([CHAT], [...calls(root), ...calls(room)])).toEqual([CHAT, ROOM]);
    expect(applyNav([CHAT], [...calls(root), ...calls(room), BACK])).toEqual([CHAT]);
    await room.view.unmount();
    const seen = watchFocus();
    await root.nav.refocus();
    expect(seen.at(-1)).toBe(`chat-room-row-${CH.navy}`);
  });
});

describe("[stack 2] a push opens the room under the Chat root", () => {
  it("[/chat, /chat/open/P] -> replace -> [/chat, /chat/T?at=P]; Back -> [/chat]; focus on the post", async () => {
    const api = member();
    const open = `${CHAT}/open/${PID(2)}`;
    const resolver = await renderApp(<Resolver />, { api, params: { postId: PID(2) } });
    const stack = applyNav([CHAT, open], calls(resolver));
    expect(stack).toEqual([CHAT, `${ROOM}?at=${PID(2)}`]);
    expect(applyNav(stack, [BACK])).toEqual([CHAT]);
    const room = await renderApp(<ChatRoom />, { api, params: { teamId: CH.navy, at: PID(2) } });
    expect(room.focus.testID()).toBe(`chat-post-${PID(2)}`);
  });
});

describe("[stack 2b] a chat push while the Chat stack is already in a room (T110)", () => {
  /** The calls the push listener makes for a tapped chat push, fed with the room's own resolver calls. */
  const tap = async (api: ChatApi, postId: string) => {
    const resolver = await renderApp(<Resolver />, { api, params: { postId } });
    return calls(resolver);
  };
  const pushCalls = [
    { method: "dismissTo", href: CHAT },
    { method: "push", href: `${CHAT}/open/${PID(2)}` },
  ];

  it("room X open -> push for a post in X: [/chat, X] -> [/chat, X?at=P]; Back -> [/chat], no second copy of the room", async () => {
    const api = member();
    const stack = applyNav([CHAT, ROOM], [...pushCalls, ...(await tap(api, PID(2)))]);
    expect(stack).toEqual([CHAT, `${ROOM}?at=${PID(2)}`]);
    expect(applyNav(stack, [BACK])).toEqual([CHAT]);
  });

  it("room Y open -> push for a post in room X: [/chat, Y] -> [/chat, X?at=P]; Back -> [/chat], Y is not left underneath", async () => {
    const roomY = `${CHAT}/e1000000-0000-4000-8000-000000000002`;
    const stack = applyNav([CHAT, roomY], [...pushCalls, ...(await tap(member(), PID(2)))]);
    expect(stack).toEqual([CHAT, `${ROOM}?at=${PID(2)}`]);
    expect(applyNav(stack, [BACK])).toEqual([CHAT]);
  });

  it("without the dismissTo the old room would stay underneath (what the sim shows the fix avoids)", async () => {
    const api = member();
    const stack = applyNav([CHAT, ROOM], [pushCalls[1] as never, ...(await tap(api, PID(2)))]);
    expect(stack).toEqual([CHAT, ROOM, `${ROOM}?at=${PID(2)}`]);
  });
});

describe("[stack 3] a push for a room I left", () => {
  it("[/chat, /chat/open/P] -> dismissTo(/chat) -> [/chat], not [/chat, /chat]; the sentence is announced", async () => {
    const api = member();
    api.chat.setAccess(CH.navy, "gone");
    const resolver = await renderApp(<Resolver />, { api, params: { postId: PID(2) } });
    const stack = applyNav([CHAT, `${CHAT}/open/${PID(2)}`], calls(resolver));
    expect(stack).toEqual([CHAT]);
    expect(said(resolver)).toContain(LOST);
  });
});

describe("[stack 4] the room's header answers 404", () => {
  it("[/chat, /chat/T] -> [/chat]; the sentence is announced", async () => {
    const api = member();
    const room = await renderApp(<ChatRoom />, { api, params: { teamId: CH.navy } });
    api.chat.setAccess(CH.navy, "gone");
    await room.queryClient.invalidateQueries({ queryKey: ["chat", "room", CH.navy] });
    await room.settle();
    expect(applyNav([CHAT, ROOM], calls(room))).toEqual([CHAT]);
    expect(said(room)).toContain(LOST);
  });
});

describe("[stack 5] the admin's room from the team page", () => {
  it("[..., team T] -> Team chat -> [..., team T, .../chat]; Back -> [..., team T]; focus: the Team chat row", async () => {
    const api = adminWorld();
    const page = await renderApp(<AdminTeamPage />, { api, params: adminParams() });
    await userEvent.press(page.byTestId("team-chat-row"));
    const room = await renderApp(<AdminRoom />, { api, params: adminParams() });
    const stack = applyNav([ADMIN_ROOT, ADMIN_TEAM], [...calls(page), ...calls(room)]);
    expect(stack).toEqual([ADMIN_ROOT, ADMIN_TEAM, `${ADMIN_TEAM}/chat`]);
    expect(room.focus.testID()).toBe("chat-room-banner");
    expect(applyNav(stack, [BACK])).toEqual([ADMIN_ROOT, ADMIN_TEAM]);
    await room.view.unmount();
    const seen = watchFocus();
    await page.nav.refocus();
    expect(seen.at(-1)).toBe("team-chat-row");
  });
});

describe("[stack 6] the Admin tab re-pressed in an admin room", () => {
  it("-> [/admin]; the draft for T is still there on reopening", async () => {
    const api = adminWorld();
    const room = await renderApp(<AdminRoom />, { api, params: adminParams() });
    await fireEvent.changeText(room.byTestId("chat-composer"), "Picture day reminder");
    expect(
      applyNav([ADMIN_ROOT, ADMIN_TEAM, `${ADMIN_TEAM}/chat`], [...calls(room), REPRESS]),
    ).toEqual([ADMIN_ROOT]);
    await room.view.unmount();
    expect(getDraft(ME, CH.navy)).toBe("Picture day reminder");
    const again = await renderApp(<AdminRoom />, { api, params: adminParams() });
    expect(again.byTestId("chat-composer").props.value).toBe("Picture day reminder");
  });
});

describe("[stack 7] Activity -> the report -> the room -> Back", () => {
  it("[/activity] -> [/activity, report R] -> [..., chat-room T]; Back -> [/activity, report R]", async () => {
    const api = reportApi();
    const list = await renderApp(<Activity />, { api });
    await userEvent.press(list.byTestId(`notice-row-${CH.notice}`));
    await list.settle();
    expect(list.router.lastHref()).toBe(`${REPORT}?orgId=${CH.org}`);
    const report = await renderApp(<ReportPage />, { api, params: reportParams });
    expect(report.focus.testID()).toBe("report-page-heading");
    await userEvent.press(report.byTestId("report-page-open"));
    const stack = applyNav([ACTIVITY], [...calls(list), ...calls(report)]);
    expect(stack).toEqual([
      ACTIVITY,
      `${REPORT}?orgId=${CH.org}`,
      `${ACTIVITY}/chat-room/${CH.navy}?at=${PID(3)}`,
    ]);
    expect(applyNav(stack, [BACK])).toEqual([ACTIVITY, `${REPORT}?orgId=${CH.org}`]);
    const room = await renderApp(<ActivityRoom />, {
      api,
      params: { teamId: CH.navy, at: PID(3) },
    });
    expect(room.focus.testID()).toBe(`chat-post-${PID(3)}`);
    await room.view.unmount();
    const seen = watchFocus();
    await report.nav.refocus();
    expect(seen.at(-1)).toBe("report-page-open");
  });
});

describe("[stack 8] a push for a report notice", () => {
  it("[/activity, /activity/N?from=push] -> replace -> [/activity, report R]", async () => {
    const api = reportApi();
    const detail = await renderApp(<ActivityNoticeDetail />, {
      api,
      params: { noticeId: CH.notice, from: "push" },
    });
    const stack = applyNav([ACTIVITY, `${ACTIVITY}/${CH.notice}?from=push`], calls(detail));
    expect(stack).toEqual([ACTIVITY, `${REPORT}?orgId=${CH.org}`]);
    expect(detail.router.calls.map((c) => c.method)).toEqual(["replace"]);
  });
});

describe("[stack 9] Close report leaves the stack alone", () => {
  it("the stack is unchanged and 'Report closed.' is announced; the page stays", async () => {
    const api = reportApi();
    const stack = [ACTIVITY, `${REPORT}?orgId=${CH.org}`];
    const report = await renderApp(<ReportPage />, { api, params: reportParams });
    await press(report, "report-page-close");
    expect(applyNav(stack, calls(report))).toEqual(stack);
    expect(said(report)).toContain("Report closed.");
    expect(report.queryByTestId("report-page-heading")).not.toBeNull();
  });
});

describe("[stack 10] sheets don't change the stack", () => {
  it("room info, the menu, who-reacted, Remove and Report open and close with no navigation", async () => {
    const mine = chatPost({
      n: 1,
      sender: PEOPLE.tanya,
      text: "Mine",
      editableUntil: new Date(Date.now() + 60_000).toISOString(),
      reactions: [{ emoji: "thumbs_up", count: 2, mine: false }],
    });
    const theirs = chatPost({ n: 2, sender: PEOPLE.rob, text: "Theirs", can: { report: true } });
    const api = navyChat(newApi({ me: aliceMe }), [mine, theirs]);
    const r = await renderApp(<ChatRoom />, { api, params: { teamId: CH.navy } });
    const press_ = async (id: string) => press(r, id);
    await press_("chat-room-title");
    await press_("chat-info-close");
    await userEvent.longPress(r.byTestId(`chat-post-${PID(1)}`));
    await r.settle();
    await press_("chat-menu-close");
    await userEvent.longPress(r.byTestId(`chat-reaction-${PID(1)}-thumbs_up`));
    await r.settle();
    await press_("chat-reactors-close");
    await userEvent.longPress(r.byTestId(`chat-post-${PID(1)}`));
    await r.settle();
    await press_("chat-menu-remove");
    await press_("chat-remove-cancel");
    await userEvent.longPress(r.byTestId(`chat-post-${PID(2)}`));
    await r.settle();
    await press_("chat-menu-report");
    await press_("chat-report-cancel");
    expect(applyNav([CHAT, ROOM], calls(r))).toEqual([CHAT, ROOM]);
    expect(calls(r)).toEqual([]);
  });
});

describe("[stack 11] the Chat tab re-pressed in a room with a typed draft", () => {
  it("-> [/chat]; reopening T shows the draft", async () => {
    const api = member();
    const room = await renderApp(<ChatRoom />, { api, params: { teamId: CH.navy } });
    await fireEvent.changeText(room.byTestId("chat-composer"), "Still typing");
    expect(applyNav([CHAT, ROOM], [...calls(room), REPRESS])).toEqual([CHAT]);
    await room.view.unmount();
    const again = await renderApp(<ChatRoom />, { api, params: { teamId: CH.navy } });
    expect(again.byTestId("chat-composer").props.value).toBe("Still typing");
  });
});

describe("[stack 12] the room opened from Activity, then lost", () => {
  it("[/activity, report R, chat-room T] -> 404 -> [/activity]; the sentence is announced", async () => {
    const api = reportApi();
    api.chat.setAccess(CH.navy, "gone");
    const room = await renderApp(<ActivityRoom />, {
      api,
      params: { teamId: CH.navy, at: PID(3) },
    });
    const stack = [
      ACTIVITY,
      `${REPORT}?orgId=${CH.org}`,
      `${ACTIVITY}/chat-room/${CH.navy}?at=${PID(3)}`,
    ];
    expect(applyNav(stack, calls(room))).toEqual([ACTIVITY]);
    expect(said(room)).toContain(LOST);
  });
});
