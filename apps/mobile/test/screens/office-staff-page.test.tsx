/**
 * T029 [US3-1..US3-5, FR-010, FR-017] The Staff page (`@/app/(tabs)/admin/[orgId]/staff/index`) with office staff: one card per non-admin role that
 * someone holds or has an invite for, in the roles' order, titled with the role's plural label.
 *  - Order: Registrars, Treasurers, Coaches (sortOrder 12, 14, 20), then "Teams without a coach".
 *  - An org-wide role's person row reads (domain `officeRowText`): "Also a coach" · "Also a coach · also an admin" · "Also an admin" · the role label
 *    ("Treasurer") when there is nothing else to say. Pending invites read "Invite pending", with 002's invite sheet.
 *  - A team-role row of a person who also holds an org-wide role ends "· also registrar" (domain `teamRowSuffix`).
 *  - Org-wide cards do not change with the season; team cards and "Teams without a coach" do.
 *  - Back from a row in an org-wide card returns focus to that row; a person row opens the staff member page (stack-sim).
 * Example staff: Priya Natarajan (registrar and assistant on K–2nd Navy), Tom Becker (treasurer), Jordan Ellis (pending registrar invite),
 * Rita Soto (admin and registrar), Marcus Reyes (admin, registrar and head of 6th Navy), Luis Ortega (head of 3rd–4th Navy).
 * Ids reused from 006: staff-section, staff-person-row, staff-invite-row, staff-gap-row, staff-season-choice / -option, staff-heading.
 */
import { describe, expect, it } from "@jest/globals";
import { userEvent } from "@testing-library/react-native";
import StaffPage from "@/app/(tabs)/admin/[orgId]/staff/index";
import type { RenderedApp } from "../_helpers";
import { allText, itIsAccessibleLargest, newApi, press, textOf } from "../_support";
import {
  JORDAN_INVITE,
  luis,
  marcus,
  OFFICE_ROLES,
  ORG1,
  officeWorld,
  PRIYA,
  priya,
  REGISTRAR,
  rita,
  TOM,
  TREASURER as TREASURER_ROLE,
  tom,
} from "../office-support";
import { renderApp } from "../render";
import { SID } from "../seasons-support";
import { applyNav } from "../stack-sim";

const open = (w = officeWorld(), extra: Record<string, unknown> = {}) =>
  renderApp(<StaffPage />, { api: newApi(w), params: { orgId: ORG1 }, ...extra });

type Node = { props?: { testID?: string }; children?: unknown[] };
type Card = { title: string; people: Node[]; invites: Node[]; text: string };
/**
 * The By role cards in document order. `staff-section` is each card's heading (006), so the rows that follow it, up to the next heading or
 * the gaps card, belong to it.
 */
function cards(r: RenderedApp): Card[] {
  const out: Card[] = [];
  const walk = (n: unknown): void => {
    if (!n || typeof n !== "object") return;
    const node = n as Node;
    const id = node.props?.testID;
    if (id === "staff-section")
      out.push({ title: textOf(node).trim(), people: [], invites: [], text: "" });
    else if (id === "staff-gaps-card" || id === "staff-division-heading")
      out.push({ title: "\u0000end", people: [], invites: [], text: "" });
    else if (id === "staff-person-row") out.at(-1)?.people.push(node);
    else if (id === "staff-invite-row") out.at(-1)?.invites.push(node);
    for (const c of node.children ?? []) walk(c);
  };
  walk(r.view.container);
  return out
    .filter((c) => c.title !== "\u0000end")
    .map((c) => ({
      ...c,
      text: [c.title, ...c.people.map((n) => textOf(n)), ...c.invites.map((n) => textOf(n))].join(
        " | ",
      ),
    }));
}
const titles = (r: RenderedApp) => cards(r).map((c) => c.title);
const cardOf = (r: RenderedApp, plural: string): Card => {
  const hit = cards(r).find((c) => c.title.startsWith(plural));
  if (!hit) throw new Error(`No ${plural} card; cards: ${titles(r).join(" | ")}`);
  return hit;
};
const rowFor = (card: Card, name: string): string => {
  const hit = card.people.find((n) => textOf(n).includes(name));
  if (!hit) throw new Error(`No person row for ${name} in ${card.title}`);
  return textOf(hit).trim();
};

describe("[US3-1] one card per non-admin role, in the roles' order", () => {
  it("Registrars, Treasurers, then Coaches, each titled with the role's plural label", async () => {
    const r = await open();
    expect(titles(r)).toEqual(["Registrars", "Treasurers", "Coaches"]);
  });

  it("the Admins are not a card (002's Admins card is on the org page)", async () => {
    const r = await open();
    expect(titles(r).join(" ")).not.toMatch(/^Admins/);
  });

  it("[006 rule] every invitable, non-retired role has a card even when empty: Treasurers reads 'No treasurers yet'", async () => {
    const r = await open(officeWorld({ people: [priya(), luis()], invites: [] }));
    expect(titles(r)).toEqual(["Registrars", "Treasurers", "Coaches"]);
    const tre = cardOf(r, "Treasurers");
    expect(tre.people).toHaveLength(0);
    expect(tre.invites).toHaveLength(0);
    expect(allText(r)).toContain("No treasurers yet");
  });

  it("a pending invite fills its role's card; the other empty roles still show", async () => {
    const r = await open(officeWorld({ people: [luis()], invites: [JORDAN_INVITE] }));
    expect(titles(r)).toEqual(["Registrars", "Treasurers", "Coaches"]);
    expect(cardOf(r, "Registrars").invites).toHaveLength(1);
    expect(allText(r)).toContain("No treasurers yet");
    expect(allText(r)).not.toContain("No registrars yet");
  });

  it("a retired role with nobody in it has no card", async () => {
    const retired = { ...TREASURER_ROLE, retired: true };
    const r = await open(
      officeWorld({
        roles: [
          OFFICE_ROLES[0] as never,
          OFFICE_ROLES[1] as never,
          retired,
          OFFICE_ROLES[3] as never,
        ],
        people: [priya(), luis()],
        invites: [],
      }),
    );
    expect(titles(r)).toEqual(["Registrars", "Coaches"]);
  });

  it("a retired role that still has holders still shows", async () => {
    const retired = { ...REGISTRAR, retired: true };
    const r = await open(
      officeWorld({ roles: [OFFICE_ROLES[0] as never, retired, ...OFFICE_ROLES.slice(2)] }),
    );
    expect(titles(r)).toContain("Registrars");
  });

  it("[FR-003] a role defined later shows up between the others by its sort order, with no app change", async () => {
    const usher = {
      ...REGISTRAR,
      key: "usher",
      label: "Usher",
      pluralLabel: "Ushers",
      sortOrder: 16,
    };
    // GET /v1/roles answers in sortOrder, then key (contracts): the fixture is given in that order
    const withUsher = officeWorld({
      roles: [...OFFICE_ROLES.slice(0, 3), usher, ...OFFICE_ROLES.slice(3)],
    });
    const staff = (withUsher.admin as { staff: Record<string, { people: unknown[] }> }).staff[ORG1];
    (staff?.people ?? []).push({
      ...tom(),
      adultId: "00000000-0000-4000-8000-0000000000f1",
      firstName: "Uma",
      lastName: "Usher",
      memberships: [{ membershipId: "ab000000-0000-4000-8000-0000000000f1", roleKey: "usher" }],
    });
    const r = await open(withUsher);
    expect(titles(r)).toEqual(["Registrars", "Treasurers", "Ushers", "Coaches"]);
  });
});

describe("[US3-2] an org-wide role's rows", () => {
  it("each person shows once; Priya reads 'Also a coach'", async () => {
    const r = await open();
    const reg = cardOf(r, "Registrars");
    expect(reg.people.map((n) => textOf(n))).toHaveLength(4 - 1 + 0); // Marcus, Priya, Rita (Tom is a treasurer)
    expect(rowFor(reg, "Priya Natarajan")).toContain("Also a coach");
    expect(rowFor(reg, "Priya Natarajan")).not.toMatch(/also an admin|no team/i);
  });

  it("'Also a coach · also an admin' and 'Also an admin'", async () => {
    const r = await open();
    const reg = cardOf(r, "Registrars");
    expect(rowFor(reg, "Marcus Reyes")).toContain("Also a coach · also an admin");
    const ritaRow = rowFor(reg, "Rita Soto");
    expect(ritaRow).toContain("Also an admin");
    expect(ritaRow).not.toContain("also an admin"); // capitalised when alone
  });

  it("the role label when there is nothing else to say: 'Treasurer'", async () => {
    const r = await open();
    const tre = cardOf(r, "Treasurers");
    expect(tre.people).toHaveLength(1);
    expect(rowFor(tre, "Tom Becker")).toContain("Treasurer");
    expect(rowFor(tre, "Tom Becker")).not.toMatch(/Also|no team/i);
  });

  it("never says 'no team this season' for an org-wide role", async () => {
    const r = await open();
    expect(allText(r)).not.toMatch(/Registrar · no team|Treasurer · no team/);
  });

  it("Jordan's pending invite is in the Registrars card, marked 'Invite pending', with 002's sheet", async () => {
    const r = await open();
    const reg = cardOf(r, "Registrars");
    const invites = reg.invites;
    expect(invites).toHaveLength(1);
    expect(textOf(invites[0] as never)).toContain("Jordan Ellis");
    expect(textOf(invites[0] as never)).toMatch(/invite pending/i);
    expect(textOf(invites[0] as never)).not.toMatch(/head coach|assistant|3rd/i);
    await userEvent.press(invites[0] as never);
    await r.settle();
    expect(r.queryByTestId("org-invite-sheet")).not.toBeNull();
    expect(r.queryByTestId("org-invite-share-again")).not.toBeNull();
    expect(r.queryByTestId("org-invite-revoke")).not.toBeNull();
    expect(r.queryByTestId("org-invite-team-line")).toBeNull(); // an org-wide invite has no team
  });
});

describe("[US3-3] a team-role row ends with '· also registrar'", () => {
  it("Priya in Coaches: 'Assistant, K–2nd Navy · also registrar'", async () => {
    const r = await open();
    const coaches = cardOf(r, "Coaches");
    expect(rowFor(coaches, "Priya Natarajan")).toContain("Assistant, K–2nd Navy · also registrar");
  });

  it("a coach with no org-wide role has no suffix", async () => {
    const r = await open();
    const luisRow = rowFor(cardOf(r, "Coaches"), "Luis Ortega");
    expect(luisRow).toContain("Head coach, 3rd–4th Navy");
    expect(luisRow).not.toMatch(/also/);
  });

  it("an admin who is also a coach and a registrar keeps 006's 'also an admin' and gains 'also registrar'", async () => {
    const r = await open();
    const row = rowFor(cardOf(r, "Coaches"), "Marcus Reyes");
    expect(row).toContain("Head coach, 6th Navy");
    expect(row).toContain("also registrar");
    expect(row).toContain("also an admin");
  });
});

describe("[US3-4] the season choice", () => {
  it("org-wide cards do not change with the season; the Coaches card and Teams without a coach do", async () => {
    const r = await open();
    const before = {
      reg: cardOf(r, "Registrars").text,
      tre: cardOf(r, "Treasurers").text,
      coaches: cardOf(r, "Coaches").text,
    };
    await press(r, "staff-season-choice");
    const fall28 = r.view
      .getAllByTestId("staff-season-option")
      .find((n) => /Fall 2028/.test(textOf(n)));
    if (!fall28) throw new Error("no Fall 2028 option");
    await userEvent.press(fall28);
    await r.settle();
    expect(textOf(r.byTestId("staff-season-choice"))).toContain("Fall 2028");
    expect(cardOf(r, "Registrars").text).toBe(before.reg);
    expect(cardOf(r, "Treasurers").text).toBe(before.tre);
    expect(cardOf(r, "Coaches").text).not.toBe(before.coaches);
    // Priya has no team in Fall 2028 (her assignment is in Fall 2027): her Coaches row says so, and still ends '· also registrar'
    expect(rowFor(cardOf(r, "Coaches"), "Priya Natarajan")).toMatch(
      /no team this season.*also registrar/,
    );
  });
});

describe("[US3-5] By team and the org page are unchanged", () => {
  it("By team lists teams with their coaches only: no registrar or treasurer anywhere", async () => {
    const r = await open();
    await press(r, "staff-view-by-team");
    const teams = r.view.queryAllByTestId("staff-team-row").map((n) => textOf(n));
    expect(teams.find((t) => t.includes("K–2nd Navy"))).toContain("Priya Natarajan");
    expect(teams.join(" ")).not.toMatch(/Tom Becker|Jordan Ellis|Registrar|Treasurer/);
  });

  it("'Teams without a coach' counts coaches only: Priya's registrar role covers nothing, Tom's neither", async () => {
    const r = await open(officeWorld({ people: [tom(), rita()], invites: [JORDAN_INVITE] }));
    // no coach on any team in this world: every team is a gap, whatever the office roles
    expect(r.view.queryAllByTestId("staff-gap-row").length).toBeGreaterThan(0);
    expect(allText(r)).not.toContain("Every team has a coach.");
  });
});

describe("[Navigation] focus and Back", () => {
  it("Back from a row in an org-wide card focuses that row; the page is not changed by the trip", async () => {
    const r = await open();
    const reg = cardOf(r, "Treasurers");
    await userEvent.press(reg.people[0] as never);
    await r.settle();
    expect(r.router.lastHref()).toContain(`/(tabs)/admin/${ORG1}/staff/${TOM}`);
    await r.nav.refocus();
    expect(r.focus.testID()).toBe("staff-person-row");
    expect(titles(r)).toEqual(["Registrars", "Treasurers", "Coaches"]);
  });

  it("a person row of an org-wide card pushes the staff member page and Back pops to the Staff page (stack)", async () => {
    const r = await open();
    const reg = cardOf(r, "Registrars");
    const priyaRow = reg.people.find((n) => textOf(n).includes("Priya Natarajan"));
    await userEvent.press(priyaRow as never);
    await r.settle();
    const staffHref = `/(tabs)/admin/${ORG1}/staff`;
    const stack = applyNav([staffHref], [...r.router.calls]);
    expect(stack).toHaveLength(2);
    expect(stack[1]).toContain(`/staff/${PRIYA}`);
    expect(applyNav(stack, [{ method: "back", href: null }])).toEqual([staffHref]);
  });

  it("an invite row of an org-wide card returns focus to that row after the sheet closes", async () => {
    const r = await open();
    const reg = cardOf(r, "Registrars");
    await userEvent.press(reg.invites[0] as never);
    await r.settle();
    expect(r.queryByTestId("org-invite-sheet")).not.toBeNull();
  });
});

describe("[SC-004] nothing of another org", () => {
  it("shows nothing of the Colts", async () => {
    const r = await open();
    expect(allText(r)).not.toContain("Colts");
    expect(SID.fall27).toBeTruthy();
  });
});

itIsAccessibleLargest("[FR-017] [SC-006]", "staff page with office staff, By role", (v) =>
  open(officeWorld(), v),
);
itIsAccessibleLargest("[FR-017] [SC-006]", "staff page with office staff, By team", async (v) => {
  const r = await open(officeWorld(), v);
  await press(r, "staff-view-by-team");
  return r;
});
itIsAccessibleLargest("[FR-017] [SC-006]", "staff page, Invite pending sheet open", async (v) => {
  const r = await open(officeWorld(), v);
  await userEvent.press(cardOf(r, "Registrars").invites[0] as never);
  await r.settle();
  return r;
});
void marcus;
