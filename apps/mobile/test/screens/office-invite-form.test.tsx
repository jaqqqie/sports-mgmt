/**
 * T013 [US1-2, FR-006] Invite staff, step 2 for an org-wide role: 002's invite form (`@/app/(tabs)/admin/[orgId]/invite`, params `{ orgId, roleKey }`),
 * titled from the role's label, "Invite a registrar" / "Invite a treasurer" (`Invite ${withArticle(lower(label))}`). It asks for a name and a phone number
 * or email only (no team, no position) and sends the chosen role key. Role words are data: a role the platform defines later gets its own title.
 */
import { describe, expect, it } from "@jest/globals";
import Invite from "@/app/(tabs)/admin/[orgId]/invite";
import { allText, fill, itIsAccessibleLargest, newApi, press } from "../_support";
import { harness } from "../fake-api/harness";
import { OFFICE_ROLES, ORG1, officeWorld } from "../office-support";
import { renderApp } from "../render";
import { role } from "../staff-support";

const open = (roleKey: string, roles = OFFICE_ROLES, extra: Record<string, unknown> = {}) =>
  renderApp(<Invite />, {
    api: newApi(officeWorld({ roles })),
    params: { orgId: ORG1, roleKey },
    ...extra,
  });

describe("[US1-2] the form's title comes from the role's label", () => {
  it.each([
    ["registrar", "Invite a registrar"],
    ["treasurer", "Invite a treasurer"],
  ])("%s -> %s (header and heading)", async (roleKey, title) => {
    const r = await open(roleKey);
    expect(harness.title).toBe(title);
    expect(allText(r)).toContain(title);
  });

  it("a role defined later gets its own title and the right article, with no app change", async () => {
    const usher = role({
      key: "usher",
      label: "Usher",
      pluralLabel: "Ushers",
      scope: "org",
      needsMfa: true,
      sortOrder: 16,
      permissions: ["season_setup.read"],
    });
    const r = await open("usher", [...OFFICE_ROLES, usher]);
    expect(harness.title).toBe("Invite an usher");
    expect(allText(r)).toContain("Invite an usher");
  });

  it("asks only for the name and a phone number or email: no team, no position", async () => {
    const r = await open("registrar");
    expect(r.queryByTestId("admin-invite-name")).not.toBeNull();
    expect(r.queryByTestId("admin-invite-contact")).not.toBeNull();
    expect(r.queryByTestId("staff-invite-team-choice")).toBeNull();
    expect(r.queryByTestId("staff-invite-position-head")).toBeNull();
    expect(r.focus.testID()).toBe("admin-invite-name");
    expect(r.focus.keyboardRaised()).toBe(true);
  });
});

describe("[US1-3] Create invite link sends the role and shares the link", () => {
  it("POST …/invites with the registrar role key, no team and no position", async () => {
    const r = await open("registrar");
    await fill(r, "admin-invite-name", "Jordan Ellis");
    await press(r, "admin-invite-kind-phone");
    await fill(r, "admin-invite-contact", "(415) 555-2671");
    await press(r, "admin-invite-submit");
    const body = r.api.callsTo("POST", `/v1/admin/orgs/${ORG1}/invites`)[0]?.body as Record<
      string,
      unknown
    >;
    expect(body).toMatchObject({
      inviteeName: "Jordan Ellis",
      contact: { kind: "phone", value: "+14155552671" },
      roleKey: "registrar",
    });
    expect(body).not.toHaveProperty("teamId");
    expect(body).not.toHaveProperty("position");
  });

  it("Back asks to discard once something is typed (nothing typed: leaves at once)", async () => {
    let r = await open("registrar");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(true);
    r = await open("registrar");
    await fill(r, "admin-invite-name", "Jo");
    await r.nav.requestBack();
    expect(r.nav.left).toBe(false);
    expect(r.queryByTestId("discard-dialog")).not.toBeNull();
  });
});

itIsAccessibleLargest("[FR-017] [SC-006]", "invite a registrar, step 2", (v) =>
  open("registrar", OFFICE_ROLES, v),
);
