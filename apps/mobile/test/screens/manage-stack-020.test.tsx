/**
 * 020 navigation contract (spec "Navigation and focus contract"; plan "Navigation contract"), proven on the pages the Manage root opens:
 *  - FR-007: the org page opened at its Admins card (`?section=admins`) and the coach team page at its Roster card (`?section=roster`)
 *    scroll there once the card is laid out and focus its heading; without `section` the page heading keeps focus, as today;
 *  - FR-006: a team card's Chat opens today's room in the Manage stack (`admin/teams/[teamId]/chat`, context "manage"); a room lost
 *    there goes to the Manage root (`dismissTo`, never a push), says the chat sentence and leaves it as the root's notice.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { act, fireEvent } from "@testing-library/react-native";
import Confirm from "@/app/(tabs)/admin/[orgId]/confirm/[inviteId]";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import ManageChatRoom from "@/app/(tabs)/admin/teams/[teamId]/chat";
import CoachTeamPage from "@/app/(tabs)/admin/teams/[teamId]/index";
import { clearTeamsNotice, useTeamsNotice } from "@/features/coach/teamsNotice";
import type { RenderedApp } from "../_helpers";
import { newApi, press } from "../_support";
import {
  AID,
  adminAcceptance,
  adminWorld,
  chargers,
  colts,
  pendingInvite,
} from "../admin-fixtures";
import { CH, chatPost, navyChat, roomRow } from "../fake-api/chat";
import { harness } from "../fake-api/harness";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";
import { coachApi015, coachMe015, ID } from "../schedules-support";
import { applyNav } from "../stack-sim";

const MANAGE = "/(tabs)/admin";
const LOST = "You're no longer in this team's chat.";

/** Lays out the View around a card at `y` (jest has no layout pass) and returns the mocked `scrollTo` of the page's ScrollView. */
async function layOut(r: RenderedApp, cardTestID: string, y: number) {
  const scrollTo = jest.fn();
  for (const ref of harness.scrollRefs) (ref.current as { scrollTo?: unknown }).scrollTo = scrollTo;
  const wrapper = r.byTestId(cardTestID).parent;
  if (!wrapper) throw new Error("no wrapper");
  await act(async () => {
    fireEvent(wrapper, "layout", { nativeEvent: { layout: { x: 0, y, width: 390, height: 300 } } });
  });
  await r.settle();
  return scrollTo;
}

describe("[FR-007] the org page opened at its Admins card", () => {
  const api = () => newApi(adminWorld([chargers(), colts()]));

  it("section=admins: scrolls to the card once it is laid out and focuses its heading", async () => {
    const r = await renderApp(<OrgPage />, {
      api: api(),
      params: { orgId: AID.org1, section: "admins" },
    });
    expect(r.focus.history()).not.toContain("org-name-heading");
    const scrollTo = await layOut(r, "org-admins-card", 640);
    expect(scrollTo).toHaveBeenCalledWith({ y: 640, animated: false });
    expect(r.focus.testID()).toBe("org-admins-heading");
  });

  it("without section: the org name keeps focus and nothing scrolls", async () => {
    const r = await renderApp(<OrgPage />, { api: api(), params: { orgId: AID.org1 } });
    const scrollTo = await layOut(r, "org-admins-card", 640);
    expect(scrollTo).not.toHaveBeenCalled();
    expect(r.focus.testID()).toBe("org-name-heading");
  });
});

describe("[FR-007] the coach team page opened at its Roster card", () => {
  it("section=roster: scrolls to the Roster card and focuses its heading", async () => {
    const r = await renderApp(<CoachTeamPage />, {
      api: coachApi015(coachMe015(aliceMe)),
      params: { teamId: ID.navy, section: "roster" },
    });
    const scrollTo = await layOut(r, "coach-roster-card", 900);
    expect(scrollTo).toHaveBeenCalledWith({ y: 900, animated: false });
    expect(r.focus.testID()).toBe("coach-roster-heading");
  });

  it("without section: the team name keeps focus", async () => {
    const r = await renderApp(<CoachTeamPage />, {
      api: coachApi015(coachMe015(aliceMe)),
      params: { teamId: ID.navy },
    });
    await layOut(r, "coach-roster-card", 900);
    expect(r.focus.testID()).toBe("coach-team-heading");
  });
});

let notice: string | null = null;
function NoticeProbe() {
  notice = useTeamsNotice();
  return null;
}

describe("[FR-006] a team card's Chat, then the room is lost", () => {
  it("[admin, admin/teams/T/chat] -> 404 -> [admin]; the sentence is announced and is the Manage root's notice", async () => {
    clearTeamsNotice();
    const api = navyChat(newApi({ me: coachMe015(aliceMe) }), [
      chatPost({ n: 1, text: "Practice moves" }),
    ]);
    api.chat.list = { active: [roomRow()], archived: [] };
    api.chat.setAccess(CH.navy, "gone");
    const room = await renderApp(
      <>
        <NoticeProbe />
        <ManageChatRoom />
      </>,
      { api, params: { teamId: CH.navy } },
    );
    const stack = applyNav([MANAGE, `${MANAGE}/teams/${CH.navy}/chat`], [...room.router.calls]);
    expect(stack).toEqual([MANAGE]);
    expect(room.router.calls.map((c) => c.method)).not.toContain("push");
    expect(room.announcements).toContain(LOST);
    expect(notice).toBe(LOST);
    clearTeamsNotice();
  });
});

describe("[US1 AS-3] a To do Confirm row, then Confirm", () => {
  it("[admin, confirm] -> Confirm -> [admin, org page]: today's exit (dismissTo [orgId]) takes the confirm page's place", async () => {
    const api = newApi(
      adminWorld(
        [chargers({ openInvites: [pendingInvite({ status: "awaiting_confirmation" })] })],
        {
          acceptances: { [AID.invite1]: adminAcceptance },
        },
      ),
    );
    const r = await renderApp(<Confirm />, {
      api,
      params: { orgId: AID.org1, inviteId: AID.invite1 },
    });
    await press(r, "admin-confirm-button");
    const confirm = `${MANAGE}/${AID.org1}/confirm/${AID.invite1}`;
    expect(applyNav([MANAGE, confirm], [...r.router.calls])).toEqual([
      MANAGE,
      `${MANAGE}/${AID.org1}`,
    ]);
  });
});
