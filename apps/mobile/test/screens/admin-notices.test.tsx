/**
 * T041 [US2] Notices for the 15 admin kinds: every kind reads as one plain sentence with no "undefined" (FR-019,
 * plan "Pinned lists": `noticeSentence` is exhaustive); targets `admin_org` and `confirm_admin_acceptance`
 * open the org page / the confirm screen (the MFA gate applies there); a notice about an org the caller no
 * longer administers (target none) opens nothing beyond the notice. Back from an org page opened from
 * Activity returns to Activity.
 * 006: with a `roleLabel` other than Admin the admin-side kinds name the role and team (contracts "Admin-side notices");
 * with no role label, or "Admin", 002's sentences are unchanged.
 */
import { describe, expect, it } from "@jest/globals";
import { NOTICE_KINDS, type NoticeItem } from "@sm/contracts";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import NoticeDetail from "@/app/(tabs)/home/activity/[noticeId]";
import Activity from "@/app/(tabs)/home/activity/index";
import { noticeSentence } from "@/features/notices/noticeText";
import { allText, newApi, press } from "../_support";
import { AID, adminNotice, adminWorld, chargers } from "../admin-fixtures";
import { aliceMe, notice } from "../fixtures";
import { renderApp } from "../render";

// The 15 admin kinds end at league_renamed; 006 appends the staff kinds after them.
const ADMIN_KINDS = NOTICE_KINDS.slice(
  NOTICE_KINDS.indexOf("admin_invite_sent"),
  NOTICE_KINDS.indexOf("league_renamed") + 1,
);
const full = {
  actorName: "Hal Okafor",
  subjectName: "Dee Park",
  orgName: "Boerne Youth Chargers",
  leagueName: "HCYFL",
  oldName: "Old Name",
  newName: "New Name",
  method: "passkey",
} as const;

const COACH = {
  actorName: "Dana Whitfield",
  subjectName: "Ashley Moore",
  orgName: "Boerne Youth Chargers",
  roleLabel: "Coach",
  teamName: "3rd–4th White",
  seasonName: "Fall 2027",
  positionLabel: "Head coach",
  position: "head",
  isAdminRole: false,
} as const;

describe("[US1] admin-side notices about a team role", () => {
  const say = (kind: NoticeItem["kind"], params: NoticeItem["params"] = COACH) =>
    noticeSentence(adminNotice({ kind, audience: "admin", params }));

  it.each([
    [
      "admin_invite_sent",
      "Dana Whitfield invited Ashley Moore to be head coach of 3rd–4th White (Fall 2027).",
    ],
    ["admin_invite_revoked", "Dana Whitfield cancelled the coach invite for Ashley Moore."],
    ["admin_invite_declined", "Ashley Moore declined the coach invite for Boerne Youth Chargers."],
    [
      "admin_acceptance_awaiting_confirmation",
      "Dana Whitfield accepted the coach invite for Boerne Youth Chargers. Confirm that it’s the person who was invited.",
    ],
    ["admin_acceptance_confirmed", "Ashley Moore is now head coach of 3rd–4th White (Fall 2027)."],
    [
      "admin_acceptance_rejected",
      "Ashley Moore’s coach invite for Boerne Youth Chargers wasn’t confirmed.",
    ],
  ] as const)("%s", (kind, sentence) => {
    expect(say(kind)).toBe(sentence);
  });

  it("an assistant place and a role with no positions read as the contracts' phrase rule", () => {
    expect(
      say("admin_invite_sent", { ...COACH, positionLabel: "Assistant", position: "assistant" }),
    ).toBe("Dana Whitfield invited Ashley Moore to be an assistant on 3rd–4th White (Fall 2027).");
    const { positionLabel: _p, position: _q, ...noPosition } = COACH;
    expect(say("admin_acceptance_confirmed", { ...noPosition, roleLabel: "Team manager" })).toBe(
      "Ashley Moore is now a team manager on 3rd–4th White (Fall 2027).",
    );
  });

  it("the Admin role keeps 002's sentences", () => {
    expect(say("admin_invite_sent", { ...full, roleLabel: "Admin", isAdminRole: true })).toBe(
      "Hal Okafor invited Dee Park to be an admin of Boerne Youth Chargers.",
    );
  });
});

describe("[FR-019] every admin kind reads as a sentence", () => {
  it("there are 15 new kinds", () => {
    expect(ADMIN_KINDS.length).toBe(15);
  });

  it.each(ADMIN_KINDS.flatMap((k) => (["admin", "subject"] as const).map((a) => [k, a] as const)))(
    "%s for the %s",
    (kind, audience) => {
      const s = noticeSentence(adminNotice({ kind, audience, params: full }));
      expect(s.length).toBeGreaterThan(10);
      expect(s).not.toMatch(/undefined|null|\[object/);
      expect(s).toMatch(/Hal Okafor|Dee Park|You|your|Boerne Youth Chargers|HCYFL|New Name/i);
    },
  );

  it.each(ADMIN_KINDS)("%s with no params at all still reads well", (kind) => {
    const s = noticeSentence(adminNotice({ kind, params: {} }));
    expect(s).not.toMatch(/undefined|null|\[object/);
    expect(s.endsWith(".")).toBe(true);
  });

  it("names the org in a removal, and who did it (the operator is the Sports app team)", () => {
    const s = noticeSentence(
      adminNotice({ kind: "admin_removed", audience: "subject", params: full }),
    );
    expect(s).toBe("Hal Okafor removed you as an admin of Boerne Youth Chargers.");
    const { actorName: _unused, ...noActor } = full;
    expect(
      noticeSentence(
        adminNotice({
          kind: "admin_removed",
          audience: "subject",
          params: { ...noActor, actorKind: "operator" },
        }),
      ),
    ).toMatch(/^The Sports app team removed you as an admin of Boerne Youth Chargers\./);
  });

  it("a co-admin reset tells you what happens next", () => {
    expect(
      noticeSentence(
        adminNotice({
          kind: "admin_mfa_reset",
          audience: "subject",
          params: { ...full, method: "co_admin" },
        }),
      ),
    ).toBe(
      "Hal Okafor reset your second sign-in step for Admin. You'll set up a new one next time you open Admin.",
    );
  });

  it("never shows a contact value or a code", () => {
    for (const kind of ADMIN_KINDS) {
      expect(noticeSentence(adminNotice({ kind, params: full }))).not.toMatch(/@|\+\d{6,}|\d{6}/);
    }
  });
});

const sentenceOf = async (n: NoticeItem) => {
  const r = await renderApp(<NoticeDetail />, {
    api: newApi({ me: aliceMe, notices: [n] }),
    params: { noticeId: n.id },
  });
  return r;
};

describe("[FR-027] notice detail for admin notices", () => {
  it("admin_org: offers 'Open organization', which opens the org page", async () => {
    const r = await sentenceOf(adminNotice());
    expect(r.focus.testID()).toBe("notice-sentence");
    await press(r, "notice-open-org");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}`);
  });

  it("confirm_admin_acceptance: offers 'Review and confirm', which opens the confirm screen", async () => {
    const r = await sentenceOf(
      adminNotice({
        kind: "admin_acceptance_awaiting_confirmation",
        adminInviteId: AID.invite1,
        target: {
          type: "confirm_admin_acceptance",
          organizationId: AID.org1,
          inviteId: AID.invite1,
        },
      }),
    );
    await press(r, "notice-open-confirm");
    expect(r.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}/confirm/${AID.invite1}`);
  });

  it("from a push, a confirm notice goes straight to the confirm screen with the org page under it", async () => {
    const n = adminNotice({
      kind: "admin_acceptance_awaiting_confirmation",
      adminInviteId: AID.invite1,
      target: { type: "confirm_admin_acceptance", organizationId: AID.org1, inviteId: AID.invite1 },
    });
    const r = await renderApp(<NoticeDetail />, {
      api: newApi({ me: aliceMe, notices: [n] }),
      params: { noticeId: n.id, from: "push" },
    });
    expect(r.router.hrefs()).toEqual([
      `/(tabs)/admin/${AID.org1}`,
      `/(tabs)/admin/${AID.org1}/confirm/${AID.invite1}`,
    ]);
  });

  it("target none (no longer an admin): nothing to open beyond the notice", async () => {
    const r = await sentenceOf(adminNotice({ target: { type: "none" } }));
    expect(r.queryByTestId("notice-open-org")).toBeNull();
    expect(r.queryByTestId("notice-open-confirm")).toBeNull();
  });

  it("a removal tells the removed admin how to get back", async () => {
    const r = await sentenceOf(adminNotice({ audience: "subject", target: { type: "none" } }));
    expect(r.queryByTestId("notice-note")).not.toBeNull();
  });
});

describe("Activity list", () => {
  it("tapping an admin_org notice opens the org page; Back from there returns to Activity", async () => {
    const n = adminNotice();
    const a = newApi({ ...adminWorld([chargers()]), notices: [n] });
    const list = await renderApp(<Activity />, { api: a });
    await press(list, `notice-row-${n.id}`);
    expect(list.router.lastHref()).toBe(`/(tabs)/admin/${AID.org1}`);
    const page = await renderApp(<OrgPage />, { api: a, params: { orgId: AID.org1 } });
    await page.nav.requestBack();
    expect(page.router.lastHref()).toBe("/(tabs)/home/activity");
  });

  it("an unread admin notice row reads its sentence", async () => {
    const n = notice({ ...adminNotice() });
    const r = await renderApp(<Activity />, { api: newApi({ me: aliceMe, notices: [n] }) });
    expect(allText(r)).toContain("as an admin of Boerne Youth Chargers");
  });
});
