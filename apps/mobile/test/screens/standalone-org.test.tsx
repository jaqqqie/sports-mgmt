/**
 * 008a (specs/008-league-layer T007; SC-003, FR-007, US1-AS2/AS3/AS4): an org with no league shows no league anywhere, and no gap.
 * Views that show a league: the Admin org list row (subtitle), the org page (`org-league`), the admin-invite accept sentence (bracket).
 * With a league each keeps today's wording. Wording table: contracts/api.md "Wording".
 * Tests-first: the contracts still make `league` / `leagueName` non-null, so this file type-checks and renders only after T004 and T014.
 */
import { describe, expect, it } from "@jest/globals";
import OrgPage from "@/app/(tabs)/admin/[orgId]/index";
import AdminRoot from "@/app/(tabs)/admin/orgs";
import AcceptAdminInvite from "@/app/admin-invite/accept";
import { allText, newApi, textOf } from "../_support";
import { ADMIN_TOKEN, AID, adminWorld, chargers, colts, rowByLabel } from "../admin-fixtures";
import { aliceMe } from "../fixtures";
import { renderApp } from "../render";

const W_ORG = "0a000000-0000-4000-8000-000000000003";
const wimberley = () =>
  chargers({ id: W_ORG, name: "Wimberley Youth Football", league: null, activity: [] });
// never print a placeholder for "no league" on a phone ("No league" is the operator's list only)
const PLACEHOLDER = /null|undefined|No league|\[object|\(\s*\)|—|–\s*$/;

describe("[SC-003, US1-AS4] the Admin org list", () => {
  const open = () =>
    renderApp(<AdminRoot />, { api: newApi(adminWorld([chargers(), colts(), wimberley()])) });

  it("the Wimberley row has no second line: its text is the org name and nothing else", async () => {
    const r = await open();
    const row = rowByLabel(r, "admin-org-row", /Wimberley/);
    // Row's decorative chevron is on every row; it is not a second line
    expect(textOf(row).replace("›", "")).toBe("Wimberley Youth Football");
    expect(String(row.props.accessibilityLabel)).not.toMatch(/,|null|undefined|No league/);
  });

  it("the rows of orgs in a league keep the league under the name", async () => {
    const r = await open();
    expect(textOf(rowByLabel(r, "admin-org-row", /Boerne/))).toContain("HCYFL");
    expect(textOf(rowByLabel(r, "admin-org-row", /Comfort/))).toContain("HCYFL");
  });

  it("the list lists all three orgs and no placeholder", async () => {
    const r = await open();
    expect(r.view.getAllByTestId("admin-org-row")).toHaveLength(3);
    expect(allText(r)).not.toMatch(PLACEHOLDER);
  });
});

describe("[SC-003, US1-AS3] the org page", () => {
  const open = (orgId: string, orgs = [chargers(), wimberley()]) =>
    renderApp(<OrgPage />, { api: newApi(adminWorld(orgs)), params: { orgId } });

  it("has the org name heading and no league element, no empty text, no placeholder", async () => {
    const r = await open(W_ORG);
    expect(r.focus.testID()).toBe("org-name-heading");
    expect(JSON.stringify(r.byTestId("org-name-heading").children)).toContain(
      "Wimberley Youth Football",
    );
    expect(r.queryByTestId("org-league")).toBeNull();
    expect(allText(r)).not.toMatch(PLACEHOLDER);
  });

  it("an org in a league keeps its league line under the name", async () => {
    const r = await open(AID.org1);
    expect(JSON.stringify(r.byTestId("org-league").children)).toContain("HCYFL");
  });

  it("[020] an admin of the standalone org only sees its row in the list, with no second line", async () => {
    const r = await renderApp(<AdminRoot />, { api: newApi(adminWorld([wimberley()])) });
    expect(r.focus.testID()).toBe("admin-orgs-title");
    expect(r.queryByTestId("org-league")).toBeNull();
    expect(r.queryByTestId("admin-org-row")).not.toBeNull();
  });
});

describe("[US1-AS2, SC-003] the accept screen", () => {
  const admin = { key: "org_admin", label: "Admin", needsMfa: true, isAdmin: true, scope: "org" };
  const registrar = {
    key: "registrar",
    label: "Registrar",
    needsMfa: true,
    isAdmin: false,
    scope: "org",
  };
  const lookup = (over: Record<string, unknown>) => ({
    state: "valid",
    inviteId: AID.invite1,
    inviter: { kind: "operator" },
    orgName: "Wimberley Youth Football",
    leagueName: null,
    needsConfirmation: false,
    role: admin,
    team: null,
    ...over,
  });
  const sentence = async (l: unknown) => {
    const r = await renderApp(<AcceptAdminInvite />, {
      api: newApi({
        me: aliceMe,
        admin: { orgs: [], activity: {}, acceptances: {}, lookups: { [ADMIN_TOKEN]: l as never } },
      }),
      params: { t: ADMIN_TOKEN },
    });
    expect(r.focus.testID()).toBe("admin-accept-sentence");
    return textOf(r.byTestId("admin-accept-sentence"));
  };

  it("admin role, no league: '… invited you to be an admin of Wimberley Youth Football.' with no bracket", async () => {
    const s = await sentence(lookup({}));
    expect(s).toMatch(/invited you to be an admin of Wimberley Youth Football\.$/);
    expect(s).not.toMatch(/[()]|null|undefined/);
  });

  it("another role, no league: '… invited you to join Wimberley Youth Football.'", async () => {
    const s = await sentence(lookup({ role: registrar }));
    expect(s).toMatch(/invited you to join Wimberley Youth Football\.$/);
    expect(s).not.toMatch(/[()]|null|undefined/);
  });

  it("a co-admin's invite to a standalone org names the inviter and still has no bracket", async () => {
    const s = await sentence(
      lookup({ inviter: { kind: "adult", firstName: "Ana" }, needsConfirmation: true }),
    );
    expect(s).toMatch(/^Ana invited you to be an admin of Wimberley Youth Football\.$/);
  });

  it("with a league both keep today's bracket", async () => {
    expect(
      await sentence(lookup({ orgName: "Boerne Youth Chargers", leagueName: "HCYFL" })),
    ).toMatch(/invited you to be an admin of Boerne Youth Chargers \(HCYFL\)\.$/);
    expect(
      await sentence(
        lookup({ orgName: "Boerne Youth Chargers", leagueName: "HCYFL", role: registrar }),
      ),
    ).toMatch(/invited you to join Boerne Youth Chargers \(HCYFL\)\.$/);
  });
});
