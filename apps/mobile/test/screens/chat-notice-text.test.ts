/**
 * T027 [US6] noticeSentence for the four chat notice kinds (`@/features/notices/noticeText`, via `@sm/domain` `chatNoticeSentence`;
 * contracts "Wording" Notices).
 *  - admin_chat_post_reported: "A message in 3rd–4th Navy’s team chat was reported." (the team's name, never the post's text, the
 *    sender or the reporter: US6-3, FR-030).
 *  - chat_report_closed, staff_chat_report_closed, admin_chat_report_closed: "Boerne Youth Chargers’ admins looked at the message you
 *    reported." (US6-4: the reporter is told the admins looked, whatever their place; none names the post, the sender or the note).
 * Pure function tests: no screen, no fake API. The kinds are cast (`as never`) so the file compiles before the contracts lane lands them.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import { noticeSentence } from "@/features/notices/noticeText";
import { notice } from "../fixtures";

const ORG = "Boerne Youth Chargers";
const TEAM = "3rd–4th Navy";
const chat = (kind: string, params: Record<string, unknown> = {}): NoticeItem =>
  notice({
    kind: kind as never,
    audience: "subject",
    childId: null,
    organizationId: "0a000000-0000-4000-8000-000000000001",
    params: { orgName: ORG, teamName: TEAM, ...params } as never,
    target: { type: "none" },
  });

describe("[US6-3] admin_chat_post_reported", () => {
  it("names the team's chat and nothing else", () => {
    expect(noticeSentence(chat("admin_chat_post_reported"))).toBe(
      "A message in 3rd–4th Navy’s team chat was reported.",
    );
  });

  it("a team name ending in 's' takes a bare apostrophe", () => {
    expect(noticeSentence(chat("admin_chat_post_reported", { teamName: "Chargers" }))).toBe(
      "A message in Chargers’ team chat was reported.",
    );
  });

  it("[FR-030] does not carry the reporter, the sender, the note or the post text even if params hold them", () => {
    const s = noticeSentence(
      chat("admin_chat_post_reported", {
        actorName: "Rob Brooks",
        subjectName: "Carlos Garza",
        note: "Not OK",
      }),
    );
    expect(s).not.toMatch(/Rob|Carlos|Not OK/);
  });
});

describe.each(["chat_report_closed", "staff_chat_report_closed", "admin_chat_report_closed"])(
  "[US6-4] %s",
  (kind) => {
    it("tells the reporter the org's admins looked at the message", () => {
      expect(noticeSentence(chat(kind))).toBe(
        "Boerne Youth Chargers’ admins looked at the message you reported.",
      );
    });

    it("names whichever org the notice is about, and no team or person", () => {
      const s = noticeSentence(
        chat(kind, { orgName: "Wimberley Wolves", actorName: "Dana Whitfield" }),
      );
      expect(s).toBe("Wimberley Wolves’ admins looked at the message you reported.");
      expect(s).not.toMatch(/Dana|Navy/);
    });
  },
);
