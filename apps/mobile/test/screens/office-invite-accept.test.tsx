/**
 * T013 [US1-4, FR-007, FR-016, FR-017] Accept an invite to an org-wide role (`@/app/admin-invite/accept`, param `{ t: <token> }`).
 * The lookup carries `role.description` and `role.scope` (contracts §1). For a registrar or treasurer:
 *  - the sentence "Hal invited you to join Boerne Youth Chargers (HCYFL)." then the role line "Registrar: <description>" (`admin-accept-role-line`)
 *    then, when the role needs MFA, "This role needs a second sign-in step. After an admin confirms you, you'll set it up on this phone."
 *    (`admin-accept-mfa-line`);
 *  - the alerts ask right after Accept describes confirmation and removal only, never teams, and records wording version
 *    `push.staff_notices.invite_org.v1` (R8); a team role keeps `push.staff_notices.invite.v3`;
 *  - the waiting state and the header title are the 006 rules read from the role's data.
 * Ids reused from 006: admin-accept-sentence, admin-accept-role-line, admin-accept-mfa-line, admin-accept-button, admin-accept-waiting,
 * invite-notifications-prompt / -heading / -not-now / -allow.
 */
import { describe, expect, it, jest } from "@jest/globals";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import { ADULT_KEYS } from "@/auth/secure-storage";
import { allText, itIsAccessibleLargest, newApi, press } from "../_support";
import { ADMIN_TOKEN, AID } from "../admin-fixtures";
import { harness } from "../fake-api/harness";
import { aliceMe } from "../fixtures";
import { REGISTRAR_DESCRIPTION, TREASURER_DESCRIPTION } from "../office-support";
import { createFakeDevice, renderApp } from "../render";

jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    get expoConfig() {
      return { extra: { appVariant: "dev" } };
    },
  },
}));

const ALICE = "00000000-0000-4000-8000-0000000000a1";
const answeredKey = `${ADULT_KEYS.staffPushPromptAnswered}.${ALICE}`;
const versionKey = `${ADULT_KEYS.staffPushPromptVersion}.${ALICE}`;

const base = {
  state: "valid",
  inviteId: AID.invite1,
  inviter: { kind: "adult", firstName: "Hal" },
  orgName: "Boerne Youth Chargers",
  leagueName: "HCYFL",
  needsConfirmation: true,
  team: null,
} as const;
const registrarInvite = {
  ...base,
  role: {
    key: "registrar",
    label: "Registrar",
    description: REGISTRAR_DESCRIPTION,
    needsMfa: true,
    isAdmin: false,
    scope: "org",
  },
} as const;
const treasurerInvite = {
  ...base,
  role: {
    key: "treasurer",
    label: "Treasurer",
    description: TREASURER_DESCRIPTION,
    needsMfa: true,
    isAdmin: false,
    scope: "org",
  },
} as const;
/** A hypothetical org-wide, non-admin role that needs no second step (its data decides what the screen says). */
const noMfaInvite = {
  ...base,
  role: {
    key: "usher",
    label: "Usher",
    description: "Helps on game days.",
    needsMfa: false,
    isAdmin: false,
    scope: "org",
  },
} as const;
const coachInvite = {
  ...base,
  role: {
    key: "coach",
    label: "Coach",
    description: "Sees only the teams they coach.",
    needsMfa: false,
    isAdmin: false,
    scope: "team",
  },
  team: { name: "3rd–4th White", seasonName: "Fall 2027", positionLabel: "Head coach" },
} as const;

const world = (lookup: unknown) =>
  newApi({
    me: aliceMe,
    admin: { orgs: [], activity: {}, acceptances: {}, lookups: { [ADMIN_TOKEN]: lookup as never } },
  });
const open = (lookup: unknown, extra: Record<string, unknown> = {}) =>
  renderApp(<AcceptAdminInvite />, { api: world(lookup), params: { t: ADMIN_TOKEN }, ...extra });
const text = (r: Awaited<ReturnType<typeof open>>, id: string) =>
  JSON.stringify(r.byTestId(id).children);

describe("[US1-4, FR-007] what the invitee sees before accepting", () => {
  it("the sentence names the inviter, the org and its league", async () => {
    const r = await open(registrarInvite);
    expect(text(r, "admin-accept-sentence")).toMatch(
      /Hal invited you to join Boerne Youth Chargers/,
    );
    expect(text(r, "admin-accept-sentence")).toContain("HCYFL");
    expect(r.focus.testID()).toBe("admin-accept-sentence");
  });

  it("shows the role's label and description from its definition", async () => {
    const r = await open(registrarInvite);
    expect(text(r, "admin-accept-role-line")).toContain(`Registrar: ${REGISTRAR_DESCRIPTION}`);
    const t = await open(treasurerInvite);
    expect(text(t, "admin-accept-role-line")).toContain(`Treasurer: ${TREASURER_DESCRIPTION}`);
  });

  it("names no team, season or position for an org-wide role", async () => {
    const r = await open(registrarInvite);
    expect(text(r, "admin-accept-role-line")).not.toMatch(
      / on |3rd–4th|K–2nd|White|Fall 2027|head coach|assistant/i,
    ); // "teams" is in the role's own description
  });

  it("says a second sign-in step is needed and when it is set up", async () => {
    const r = await open(registrarInvite);
    expect(text(r, "admin-accept-mfa-line")).toMatch(
      /This role needs a second sign-in step\. After an admin confirms you, you.ll set it up on this phone\./,
    );
    expect(text(r, "admin-accept-mfa-line")).not.toMatch(/No second sign-in step is needed/);
  });

  it("a role that needs no second step says so (the line follows needsMfa, not the role's name)", async () => {
    const r = await open(noMfaInvite);
    expect(text(r, "admin-accept-role-line")).toContain("Usher: Helps on game days.");
    expect(text(r, "admin-accept-mfa-line")).toContain("No second sign-in step is needed.");
  });

  it("a team role is unchanged: role line with the team, no org-wide wording", async () => {
    const r = await open(coachInvite);
    expect(text(r, "admin-accept-role-line")).toContain(
      "Coach: head coach of 3rd–4th White (Fall 2027)",
    );
  });

  it("the header title is 'Invitation' for an org-wide non-admin role", async () => {
    await open(registrarInvite);
    expect(harness.title).toBe("Invitation");
  });
});

describe("[FR-016, R8] the alerts ask after Accept for an org-wide role", () => {
  const BODY =
    "We'll tell you on this phone when an admin confirms you or removes you. Alerts never include names. You can turn them off in Account.";

  it("asks before the waiting state, with wording about confirmation and removal and no word about teams", async () => {
    const r = await open(registrarInvite);
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("invite-notifications-prompt")).not.toBeNull();
    expect(r.queryByTestId("admin-accept-waiting")).toBeNull();
    expect(r.focus.testID()).toBe("invite-notifications-heading");
    const t = allText(r);
    expect(t).toContain("Want a heads-up when an admin confirms you?");
    expect(t.replace(/[’‘]/g, "'")).toContain(BODY);
    expect(JSON.stringify(r.byTestId("invite-notifications-prompt").children)).not.toMatch(/team/i);
  });

  it("'Not now' records a no under the org-wide wording version, then shows the wait", async () => {
    const r = await open(registrarInvite);
    await press(r, "admin-accept-button");
    await press(r, "invite-notifications-not-now");
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      purpose: "staff_notices",
      granted: false,
      consentWordingVersion: "push.staff_notices.invite_org.v1",
    });
    expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
  });

  it("'Turn on alerts' records the yes under the org-wide wording version and marks it answered", async () => {
    const device = createFakeDevice();
    const r = await open(treasurerInvite, { device });
    await press(r, "admin-accept-button");
    await press(r, "invite-notifications-allow");
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      purpose: "staff_notices",
      granted: true,
      consentWordingVersion: "push.staff_notices.invite_org.v1",
    });
    expect(device.secureStore.get(answeredKey)).toBe("true");
    expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
  });

  it("a team role keeps its own wording version and its team wording", async () => {
    const r = await open(coachInvite);
    await press(r, "admin-accept-button");
    expect(allText(r)).toMatch(/team/i);
    await press(r, "invite-notifications-not-now");
    expect(r.api.callsTo("POST", "/v1/consent")[0]?.body).toMatchObject({
      consentWordingVersion: "push.staff_notices.invite.v3",
    });
  });

  it("already answered on this phone: straight to the wait", async () => {
    const device = createFakeDevice();
    device.secureStore.set(answeredKey, "true");
    device.secureStore.set(versionKey, "push.staff_notices.invite_org.v1");
    const r = await open(registrarInvite, { device });
    await press(r, "admin-accept-button");
    expect(r.queryByTestId("invite-notifications-prompt")).toBeNull();
    expect(r.queryByTestId("admin-accept-waiting")).not.toBeNull();
  });
});

describe("[US1-7] already holds the role (lookup state already_admin)", () => {
  // T009/T006: the lookup must carry the invite's role with this state: { state: "already_admin", role: { key, label, isAdmin, ... } }.
  const already = (label: string, isAdmin: boolean) => ({
    state: "already_admin",
    role: {
      key: label.toLowerCase(),
      label,
      description: "x",
      needsMfa: true,
      isAdmin,
      scope: "org",
    },
  });

  it("a registrar opening a registrar invite reads 'You're already a registrar of this organization', built from the role label, with no Accept", async () => {
    const r = await open(already("Registrar", false));
    expect(text(r, "admin-accept-sentence").replace(/[\u2019]/g, "'")).toContain(
      "You're already a registrar of this organization",
    );
    expect(text(r, "admin-accept-sentence")).not.toMatch(/admin/i);
    expect(r.queryByTestId("admin-accept-button")).toBeNull();
  });

  it("the article follows the label: a treasurer is 'a treasurer'", async () => {
    const r = await open(already("Treasurer", false));
    expect(text(r, "admin-accept-sentence").replace(/[\u2019]/g, "'")).toContain(
      "You're already a treasurer of this organization",
    );
  });

  it("an admin role keeps 'You're already an admin of this organization'", async () => {
    const r = await open(already("Admin", true));
    expect(text(r, "admin-accept-sentence").replace(/[\u2019]/g, "'")).toContain(
      "You're already an admin of this organization",
    );
  });

  it("a lookup with no role (today's shape) keeps the admin wording", async () => {
    const r = await open({ state: "already_admin" });
    expect(text(r, "admin-accept-sentence").replace(/[\u2019]/g, "'")).toContain(
      "You're already an admin of this organization",
    );
  });
});

describe("[US1-4] the waiting state", () => {
  it("'You're not a registrar yet' with the second step to come; never 'admin'", async () => {
    const r = await open(registrarInvite);
    await press(r, "admin-accept-button");
    await press(r, "invite-notifications-not-now");
    const t = allText(r);
    expect(t).toContain("Waiting for an admin to confirm");
    expect(t).toContain(
      "You’re not a registrar yet. You’ll get a notice in Activity once an admin of the organization confirms it’s you, and then you’ll set up your second sign-in step.",
    );
    expect(t).not.toMatch(/not an admin yet/i);
  });
});

itIsAccessibleLargest("[FR-017] [SC-006]", "accept a registrar invite", (v) =>
  open(registrarInvite, v),
);
itIsAccessibleLargest("[FR-017] [SC-006]", "accept a treasurer invite", (v) =>
  open(treasurerInvite, v),
);
itIsAccessibleLargest(
  "[FR-017] [SC-006]",
  "the alerts ask after accepting a registrar invite",
  async (v) => {
    const r = await open(registrarInvite, v);
    await press(r, "admin-accept-button");
    return r;
  },
);
itIsAccessibleLargest(
  "[FR-017] [SC-006]",
  "a registrar waiting for an admin to confirm",
  async (v) => {
    const r = await open(registrarInvite, v);
    await press(r, "admin-accept-button");
    await press(r, "invite-notifications-not-now");
    return r;
  },
);
