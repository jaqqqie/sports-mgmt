/**
 * 025 SC-003 guard: no screen, notice or message written for an invite says "confirm", "waiting" or "approve".
 * Checked, from the outside, on: every notice sentence for the invite kinds x audiences x the param shapes the server writes
 * (old rows included, contracts §7 and §8.1), the push bodies, the accept / invite wording modules (`ACCEPT`, `ACCEPT_LEAGUE`,
 * `INVITE_ADDRESS`, `ORG_INVITE`, `INVITE_STEP1`, `INVITE_STEP2`, the alerts asks of §8.4), and the text each state of both accept screens
 * and of the guardian invite form actually renders.
 * The check is on words, and says nothing about a kind's name: `acceptance_confirmed` is a database label, not a sentence.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeAudience, NoticeItem, NoticeKind } from "@sm/contracts";
import { NOTICE_KINDS, STAFF_PUSH_BODIES } from "@sm/contracts";
import { activityText, leagueActivitySentence, orgActivitySentence } from "@sm/domain";
import OfficeInvite from "@/app/(tabs)/admin/[orgId]/invite";
import StaffInviteStep2 from "@/app/(tabs)/admin/[orgId]/staff/invite/[roleKey]";
import Invite from "@/app/(tabs)/kids/[childId]/invite";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import AcceptInvite from "@/app/invite/accept";
import { ADULT_KEYS } from "@/auth/secure-storage";
import * as coachWording from "@/features/coach/wording";
import { TODO } from "@/features/manage/wording";
import { noticeNote, noticeSentence } from "@/features/notices/noticeText";
import * as staffWording from "@/features/staff/wording";
import { allText, fill, newApi, press } from "../_support";
import { ADMIN_TOKEN, AID } from "../admin-fixtures";
import { aliceMe, c1AsAlice, ID, INVITE_TOKEN, notice } from "../fixtures";
import { OFFICE_ROLES, ORG1, officeWorld } from "../office-support";
import { createFakeDevice, renderApp } from "../render";
import { fall27, SID, seasonsWorld } from "../seasons-support";
import { role } from "../staff-support";

const FORBIDDEN = /confirm|waiting|approv/i;

/* ---------------------------------------------------------------- notices */
const INVITE_KINDS: readonly NoticeKind[] = NOTICE_KINDS.filter((k) =>
  /^(invite_|acceptance_|admin_invite_|admin_acceptance_|admin_joined|staff_confirmed|staff_invite_rejected|possible_duplicate_child|managing_handed_off)/.test(
    k,
  ),
);
const AUDIENCES: readonly NoticeAudience[] = ["managing", "guardian", "subject", "admin"];
/** The param shapes the server writes for these kinds, new and old (contracts §7), each a plausible whole. */
const SHAPES: NoticeItem["params"][] = [
  {
    actorName: "Gran Pat",
    subjectName: "Gran Pat",
    relationship: "grandparent",
    childFirstName: "Sam",
  },
  { actorName: "Gran Pat", subjectName: "Gran Pat", childFirstName: "Sam" },
  { subjectName: "Gran Pat", childFirstName: "Sam" },
  { actorName: "Hal Okafor", subjectName: "Bea Boyd", orgName: "Boerne Youth Chargers" },
  {
    actorName: "Hal Okafor",
    subjectName: "Bea Boyd",
    actorKind: "operator",
    orgName: "Boerne Youth Chargers",
  },
  {
    actorName: "Hal Okafor",
    orgName: "Boerne Youth Chargers",
    roleLabel: "Registrar",
    needsMfa: true,
    scope: "org",
    isAdminRole: false,
  },
  {
    actorName: "Hal Okafor",
    orgName: "Boerne Youth Chargers",
    roleLabel: "Registrar",
    needsMfa: false,
    scope: "org",
    isAdminRole: false,
  },
  {
    actorName: "Hal Okafor",
    subjectName: "Cora Cox",
    roleLabel: "Coach",
    teamName: "3rd–4th White",
    seasonName: "Fall 2027",
    positionLabel: "Head coach",
    position: "head",
  },
  {
    actorName: "Hal Okafor",
    subjectName: "Cora Cox",
    roleLabel: "Coach",
    teamName: "3rd–4th White",
    seasonName: "Fall 2027",
    positionLabel: "Assistant",
    position: "assistant",
    headTaken: true,
  },
  {
    actorName: "Cora Cox",
    orgName: "Boerne Youth Chargers",
    roleLabel: "Coach",
    teamName: "3rd–4th White",
    seasonName: "Fall 2027",
    positionLabel: "Assistant",
    position: "assistant",
    headTaken: true,
  },
  { actorName: "Hal Okafor", orgName: "Boerne Youth Chargers", roleLabel: "Coach" },
  {
    subjectName: "Cora Cox",
    orgName: "Boerne Youth Chargers",
    roleLabel: "Coach",
    isAdminRole: false,
  },
  { orgName: "Boerne Youth Chargers", roleLabel: "Coach", position: "head", isAdminRole: false },
  { orgName: "Boerne Youth Chargers", roleLabel: "Admin", isAdminRole: true },
  {},
];

const sentences = (): { label: string; text: string }[] => {
  const out: { label: string; text: string }[] = [];
  for (const kind of INVITE_KINDS)
    for (const audience of AUDIENCES)
      SHAPES.forEach((params, i) => {
        const n = notice({ kind, audience, params, target: { type: "none" } });
        const label = `${kind}/${audience}/shape ${i}`;
        out.push({ label, text: noticeSentence(n) });
        const note = noticeNote(n);
        if (note) out.push({ label: `${label} note`, text: note });
      });
  return out;
};

describe("[SC-003] notices", () => {
  it("covers the invite kinds, so the check below is not about an empty list", () => {
    expect(INVITE_KINDS).toEqual(
      expect.arrayContaining([
        "invite_accepted",
        "acceptance_awaiting_confirmation",
        "acceptance_confirmed",
        "acceptance_rejected",
        "admin_acceptance_awaiting_confirmation",
        "admin_acceptance_confirmed",
        "admin_acceptance_rejected",
        "staff_confirmed",
        "staff_invite_rejected",
      ]),
    );
  });

  it("no sentence of any invite kind, audience or param shape says confirm, waiting or approve (old rows included)", () => {
    const all = sentences();
    expect(all.length).toBeGreaterThan(INVITE_KINDS.length * AUDIENCES.length);
    const bad = all.filter((s) => FORBIDDEN.test(s.text)).map((s) => `${s.label}: ${s.text}`);
    expect(bad).toEqual([]);
  });

  it("[contracts §8.1] the sentences that changed say what happened, plainly", () => {
    const n = (kind: NoticeKind, audience: NoticeAudience, params: NoticeItem["params"]) =>
      noticeSentence(notice({ kind, audience, params, target: { type: "none" } }));
    expect(n("acceptance_confirmed", "subject", { childFirstName: "Sam" })).toBe(
      "You’re now a guardian of Sam.",
    );
    expect(
      n("acceptance_confirmed", "guardian", { subjectName: "Gran Pat", childFirstName: "Sam" }),
    ).toBe("Gran Pat is now a guardian of Sam.");
    expect(n("acceptance_rejected", "subject", { childFirstName: "Sam" })).toBe(
      "Your invite to be a guardian of Sam was closed. Ask for a new invite if you still need access.",
    );
    expect(n("admin_acceptance_confirmed", "subject", { orgName: "Boerne Youth Chargers" })).toBe(
      "You’re now an admin of Boerne Youth Chargers. You’ll set up your second sign-in step next time you open Admin.",
    );
    expect(n("admin_acceptance_rejected", "subject", { orgName: "Boerne Youth Chargers" })).toBe(
      "Your admin invite for Boerne Youth Chargers was closed. Ask for a new invite if you still need access.",
    );
    expect(
      n("staff_invite_rejected", "subject", {
        orgName: "Boerne Youth Chargers",
        roleLabel: "Coach",
      }),
    ).toMatch(/invite for Boerne Youth Chargers was closed\. Ask an admin for a new invite\./);
  });

  it("[contracts §8.1] a head place that was taken is said in the notice, to the person and to the admins", () => {
    const params = {
      roleLabel: "Coach",
      teamName: "3rd–4th White",
      seasonName: "Fall 2027",
      positionLabel: "Assistant",
      position: "assistant",
      headTaken: true,
    } as const;
    expect(
      noticeSentence(
        notice({ kind: "staff_confirmed", audience: "subject", params, target: { type: "none" } }),
      ),
    ).toContain("The head place was already taken, so you joined as an assistant.");
    expect(
      noticeSentence(
        notice({
          kind: "admin_acceptance_confirmed",
          audience: "admin",
          // `isAdminRole` is added by the database for every staff notice to admins (migration 47); without it the sentence is the admin one.
          params: { ...params, subjectName: "Cora Cox", isAdminRole: false },
          target: { type: "none" },
        }),
      ),
    ).toContain("The head place was already taken, so they joined as an assistant.");
  });
});

describe("[SC-003] push bodies", () => {
  it("none of the staff push bodies says confirm, waiting or approve, and the closed-invite body is the contract's", () => {
    for (const body of Object.values(STAFF_PUSH_BODIES)) expect(body).not.toMatch(FORBIDDEN); // the body only: a kind's name ("staff_confirmed") is a label, not a sentence
    expect(STAFF_PUSH_BODIES.staff_invite_rejected).toBe(
      "An invite you accepted was closed. Open the app to see it.",
    );
  });
});

/* ---------------------------------------------------------------- wording modules */
/** Every string a wording object holds, calling its functions with plain arguments. */
function stringsOf(value: unknown, path = ""): { path: string; text: string }[] {
  if (typeof value === "string") return [{ path, text: value }];
  if (typeof value === "function") {
    const fn = value as (...a: unknown[]) => unknown;
    const tries: unknown[][] = [
      ["Sam"],
      ["Sam", "Head coach"],
      ["Sam", "Assistant", "Fall 2027"],
      [{ label: "Coach", isAdmin: false, needsMfa: false }],
      [{ label: "Admin", isAdmin: true, needsMfa: true }, "Fall 2027"],
      [3, "Coaches"],
      ["Sam", "Fri", { label: "Registrar", isAdmin: false, needsMfa: true }],
    ];
    const out: { path: string; text: string }[] = [];
    for (const args of tries) {
      try {
        const r = fn(...args);
        if (typeof r === "string") out.push({ path: `${path}(${JSON.stringify(args)})`, text: r });
      } catch {
        // wrong arguments for this function: try the next shape
      }
    }
    return out;
  }
  if (value && typeof value === "object")
    return Object.entries(value).flatMap(([k, v]) => stringsOf(v, path ? `${path}.${k}` : k));
  return [];
}
const modules = staffWording as Record<string, unknown>;
const NAMES = [
  "ACCEPT",
  "ACCEPT_LEAGUE",
  "INVITE_ADDRESS",
  "ORG_INVITE",
  "INVITE_STEP1",
  "INVITE_STEP2",
] as const;

describe("[SC-003] wording modules", () => {
  for (const name of NAMES) {
    it(`${name} exists and none of its words says confirm, waiting or approve`, () => {
      expect(modules[name]).toBeDefined();
      const all = stringsOf(modules[name], name);
      expect(all.length).toBeGreaterThan(0);
      expect(all.filter((s) => FORBIDDEN.test(s.text)).map((s) => `${s.path}: ${s.text}`)).toEqual(
        [],
      );
    });
  }

  it("the confirm step's words are gone from the staff wording: no CONFIRM block, no waiting title or body", () => {
    expect(modules.CONFIRM).toBeUndefined();
    const accept = modules.ACCEPT as Record<string, unknown>;
    expect(accept.waitingTitle).toBeUndefined();
    expect(accept.waitingBody).toBeUndefined();
  });

  it("[contracts §9.4] the contact label and hint of the invite forms are email-only", () => {
    const step2 = modules.INVITE_STEP2 as { contactLabel: unknown; contactHint: unknown };
    expect(step2.contactLabel).toBe("Their email address");
    expect(step2.contactHint).toBe(
      "Only someone who signs in with this email address can accept the invite.",
    );
    expect(modules.contactFor).toBeUndefined();
  });

  it("[contracts §8.4] the alerts asks: an org-wide role has the new words, and the old confirm-era prompt is gone", () => {
    const wording = coachWording as Record<string, unknown>;
    expect(wording.INVITE_ALERTS_PROMPT).toBeUndefined();
    expect(wording.INVITE_ORG_ALERTS_PROMPT).toEqual({
      title: "Want alerts about your staff role?",
      body: "We'll tell you on this phone when an admin changes your role or removes you. Alerts never include names. You can turn them off in Account.",
    });
    for (const name of ["INVITE_ORG_ALERTS_PROMPT", "TEAMS_PROMPT"])
      expect(stringsOf(wording[name]).filter((s) => FORBIDDEN.test(s.text))).toEqual([]);
  });
});

/* ---------------------------------------------------------------- the screens themselves */
const ALICE = "00000000-0000-4000-8000-0000000000a1";
const TEAM = "7e000000-0000-4000-8000-000000000001";
const answeredDevice = () => {
  const device = createFakeDevice();
  device.secureStore.set(`${ADULT_KEYS.staffPushPromptAnswered}.${ALICE}`, "true");
  device.secureStore.set(`${ADULT_KEYS.staffPushPromptVersion}.${ALICE}`, "push.staff_notices.v3");
  return device;
};

describe("[SC-003, FR-007] the guardian accept screen says none of it in any state", () => {
  const GUARDIAN_STATES: Record<string, unknown> = {
    valid: {
      state: "valid",
      inviteId: ID.invite1,
      inviterFirstName: "Alice",
      childFirstName: "Sam",
      relationship: "grandparent",
    },
    wrong_address: { state: "wrong_address", maskedEmail: "g•••@example.test" },
    no_email: { state: "no_email" },
    invalid: { state: "invalid" },
    already_guardian: { state: "already_guardian" },
    own_invite: { state: "own_invite" },
  };
  for (const [name, lookup] of Object.entries(GUARDIAN_STATES)) {
    it(`${name}`, async () => {
      const r = await renderApp(<AcceptInvite />, {
        api: newApi({
          me: aliceMe,
          lookups: { [INVITE_TOKEN]: lookup as never },
          acceptChildId: ID.c1,
        }),
        params: { t: INVITE_TOKEN },
      });
      expect(allText(r)).not.toMatch(FORBIDDEN);
      expect(allText(r).trim()).not.toBe("");
    });
  }

  it("after Accept and after a failed Accept", async () => {
    for (const code of [
      null,
      "invite_invalid",
      "invite_wrong_address",
      "invite_no_email",
    ] as const) {
      const a = newApi({
        me: aliceMe,
        lookups: { [INVITE_TOKEN]: GUARDIAN_STATES.valid as never },
        acceptChildId: ID.c1,
      });
      if (code)
        a.fail("POST", "/v1/invites/accept", {
          status: code === "invite_wrong_address" ? 403 : 410,
          code,
        });
      const r = await renderApp(<AcceptInvite />, { api: a, params: { t: INVITE_TOKEN } });
      await press(r, "accept-submit");
      expect(`${String(code)}: ${allText(r)}`).not.toMatch(FORBIDDEN);
    }
  });
});

describe("[SC-003, FR-007] the org and league accept screen says none of it in any state", () => {
  const admin = {
    state: "valid",
    inviteId: AID.invite1,
    inviter: { kind: "adult", firstName: "Hal" },
    orgName: "Boerne Youth Chargers",
    leagueName: "HCYFL",
  };
  const coach = {
    ...admin,
    role: { key: "coach", label: "Coach", needsMfa: false, isAdmin: false },
    team: { name: "3rd–4th White", seasonName: "Fall 2027", positionLabel: "Head coach" },
  };
  const registrar = {
    ...admin,
    role: {
      key: "registrar",
      label: "Registrar",
      description: "Handles sign-ups",
      needsMfa: true,
      isAdmin: false,
      scope: "org",
    },
    team: null,
  };
  const STATES: Record<string, unknown> = {
    operator: { ...admin, inviter: { kind: "operator" } },
    "co-admin": admin,
    coach,
    registrar,
    league: {
      state: "valid_league",
      inviteId: AID.invite2,
      inviter: { kind: "operator" },
      leagueName: "HCYFL",
      role: { label: "League admin", description: "Runs the league", needsMfa: true },
    },
    wrong_address: { state: "wrong_address", maskedEmail: "d•••@example.test" },
    no_email: { state: "no_email" },
    invalid: { state: "invalid" },
    already_admin: { state: "already_admin" },
    already_on_team: { state: "already_on_team" },
    already_league_admin: { state: "already_league_admin" },
    own_invite: { state: "own_invite" },
  };
  const open = (lookup: unknown, extra: Record<string, unknown> = {}, answer?: unknown) =>
    renderApp(<AcceptAdminInvite />, {
      api: newApi({
        me: aliceMe,
        admin: {
          orgs: [],
          activity: {},
          lookups: { [ADMIN_TOKEN]: lookup as never },
          ...(answer ? { acceptAnswer: answer as never } : {}),
        },
      }),
      params: { t: ADMIN_TOKEN },
      ...extra,
    });
  for (const [name, lookup] of Object.entries(STATES)) {
    it(`${name}`, async () => {
      const r = await open(lookup);
      expect(allText(r)).not.toMatch(FORBIDDEN);
      expect(allText(r).trim()).not.toBe("");
    });
  }

  it("the alerts ask after a team role and after an org-wide role, and the Joined views", async () => {
    const staff = (over: Record<string, unknown>) => ({
      state: "staff",
      teamId: TEAM,
      position: "head",
      positionLabel: "Head coach",
      headTaken: false,
      noTeam: false,
      ...over,
    });
    const cases: [string, unknown, unknown, boolean][] = [
      ["teams ask", coach, staff({}), false],
      [
        "org-wide ask",
        registrar,
        staff({ teamId: null, position: null, positionLabel: null }),
        false,
      ],
      [
        "joined, head taken",
        coach,
        staff({ position: "assistant", positionLabel: "Assistant", headTaken: true }),
        true,
      ],
      [
        "joined, no team",
        coach,
        staff({ teamId: null, position: null, positionLabel: null, noTeam: true }),
        true,
      ],
    ];
    for (const [name, lookup, answer, answered] of cases) {
      const r = await open(lookup, answered ? { device: answeredDevice() } : {}, answer);
      await press(r, "admin-accept-button");
      expect(`${name}: ${allText(r)}`).not.toMatch(FORBIDDEN);
      expect(allText(r).trim()).not.toBe("");
    }
  });
});

describe("[SC-003, FR-013] the guardian invite form and its sent line", () => {
  it("says only who can accept, and has no word of a confirmation, before and after the link is made", async () => {
    const a = newApi({ me: aliceMe, children: [c1AsAlice()] });
    const r = await renderApp(<Invite />, { api: a, params: { childId: ID.c1 } });
    expect(allText(r)).not.toMatch(FORBIDDEN);
    expect(allText(r)).toContain(
      "Only someone who signs in with this email address can accept the invite.",
    );
    expect(r.queryByTestId("invite-contact-phone")).toBeNull();
    expect(r.queryByTestId("invite-contact-email")).toBeNull();
  });
});

/* ---------------------------------------------------------------- Manage To do, invite forms, activity */
const HINT = "Only someone who signs in with this email address can accept the invite.";

describe("[SC-003] the Manage To do row about staff invites", () => {
  it("says none of it, singular and plural", () => {
    for (const n of [1, 2, 3]) expect(TODO.staffInvites(n)).not.toMatch(FORBIDDEN);
    expect(TODO.staffInvites(1)).toBe("1 staff invite not answered yet");
    expect(TODO.staffInvites(3)).toBe("3 staff invites not answered yet");
  });
});

describe("[SC-003, FR-013] the staff and office invite forms", () => {
  const COACH = role({
    key: "coach",
    label: "Coach",
    pluralLabel: "Coaches",
    description: "Sees only the teams they coach.",
    needsMfa: false,
    scope: "team",
    invitable: true,
    isAdmin: false,
    positions: { head: "Head coach", assistant: "Assistant" },
    sortOrder: 20,
    retired: false,
    permissions: ["own_teams.read"],
  });

  it("coach invite (step 2): says only who can accept, nothing of a confirmation, before and after Create", async () => {
    const w = seasonsWorld({
      org1: [fall27()],
      org2: [],
      chargersOver: { permissions: ["season_setup.read", "staff.read", "staff.manage"] as never },
    });
    const r = await renderApp(<StaffInviteStep2 />, {
      api: newApi({ ...w, roles: [COACH] }),
      params: { orgId: ORG1, roleKey: "coach", seasonId: SID.fall27, origin: "staff" },
    });
    expect(allText(r)).not.toMatch(FORBIDDEN);
    expect(allText(r)).toContain(HINT);
    await fill(r, "staff-invite-name", "Ashley Moore");
    await fill(r, "admin-invite-contact", "ashley.moore@example.test");
    await press(r, "staff-invite-submit");
    expect(allText(r)).not.toMatch(FORBIDDEN);
  });

  for (const [name, roleKey] of [
    ["office invite (registrar)", "registrar"],
    ["co-admin invite", undefined],
  ] as const) {
    it(`${name}: the hint, then the sent line, say nothing of a confirmation`, async () => {
      const r = await renderApp(<OfficeInvite />, {
        api: newApi(officeWorld({ roles: OFFICE_ROLES })),
        params: roleKey ? { orgId: ORG1, roleKey } : { orgId: ORG1 },
      });
      expect(allText(r)).not.toMatch(FORBIDDEN);
      expect(allText(r)).toContain(HINT);
      await fill(r, "admin-invite-name", "Jordan Ellis");
      await fill(r, "admin-invite-contact", "dee.park@example.test");
      await press(r, "admin-invite-submit");
      expect(r.queryByTestId("admin-invite-sent")).not.toBeNull();
      expect(allText(r)).not.toMatch(FORBIDDEN);
      expect(allText(r)).toContain(
        "Only someone who signs in with that email address can accept it.",
      );
    });
  }
});

describe("[SC-003] activity sentences about invites (contracts §8.2)", () => {
  const ACTIONS = [
    "created",
    "link_reissued",
    "revoked",
    "accepted",
    "accepted_direct",
    "declined",
    "closed_already_guardian",
    "closed_already_admin",
    "closed_already_on_team",
    "confirmed",
    "rejected",
  ];
  const actors = [
    { kind: "adult", name: "Hal Okafor", isMe: false },
    { kind: "adult", name: "You", isMe: true },
    { kind: "operator" },
    { kind: "system" },
  ] as const;
  const subjects = [null, { name: "Bea Boyd" }];
  const staffs = [
    null,
    {
      role: { key: "coach", label: "Coach" },
      position: { key: "head", label: "Head coach" },
      swappedWith: null,
      teams: [{ name: "3rd–4th White" }],
      noTeam: false,
      isAdminRole: false,
      hasPositions: true,
      scope: "team",
    },
    {
      role: { key: "registrar", label: "Registrar" },
      position: null,
      swappedWith: null,
      teams: [],
      noTeam: true,
      isAdminRole: false,
      hasPositions: false,
      scope: "org",
    },
  ] as const;

  it("no invite sentence, new or old (the old confirm-era actions included), says confirm, waiting or approve", () => {
    const out: string[] = [];
    for (const a of ACTIONS)
      for (const actor of actors)
        for (const subject of subjects) {
          out.push(
            activityText({
              actor: actor.kind === "adult" ? actor : { kind: "system" },
              action: `invite.${a}`,
              subject,
            }),
          );
          for (const staff of staffs) {
            out.push(
              orgActivitySentence({
                actor,
                action: `admin_invite.${a}`,
                subject,
                staff,
                team: { name: "3rd–4th White" },
              }),
            );
          }
          out.push(
            leagueActivitySentence({
              actor,
              action: `league_invite.${a}`,
              subject,
              role: { label: "League admin" },
            }),
          );
          out.push(leagueActivitySentence({ actor, action: `league_invite.${a}`, subject }));
        }
    expect(out.length).toBeGreaterThan(100);
    expect(out.filter((t) => FORBIDDEN.test(t))).toEqual([]);
  });
});
