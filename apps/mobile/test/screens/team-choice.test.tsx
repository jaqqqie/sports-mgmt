/**
 * [US2-AS2, SC-007, Principle XI] The Team card's choice (`features/rosters/TeamChoiceCard.tsx`, shown in the registration view
 * `@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]`): radios with `checked`, the "now" marker in the label, the count in the label,
 * targets of at least 44 pt, a header for the card, Save team disabled until the choice differs from what is saved. Behaviour of the saves is in
 * registration-view-team.test.tsx. Test ids: registration-team-heading, registration-team-option-<teamId|none>, registration-team-save.
 * Excluded from jest and tsc until T029 lands the card.
 */
import { describe, expect, it } from "@jest/globals";
import View from "@/app/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations/[registrationId]";
import { itIsAccessibleLargest, press, tapSize, textOf } from "../_support";
import { REGID, rosterApi, T } from "../fake-api/rosters";
import { renderApp } from "../render";
import { ORG1, SID } from "../seasons-support";

const LILY = REGID(14);
const LEO = REGID(6);
const open = (id: string, o: Record<string, unknown> = {}) =>
  renderApp(<View />, {
    api: rosterApi(),
    params: { orgId: ORG1, seasonId: SID.fall27, registrationId: id },
    ...o,
  });
const checked = (n: { props: Record<string, unknown> }) =>
  (n.props.accessibilityState as { checked?: boolean } | undefined)?.checked;

describe("[US2-AS2] the choice is a radio group", () => {
  it("the card title is a header", async () => {
    const r = await open(LILY);
    const h = r.byTestId("registration-team-heading");
    expect(["header", "heading"]).toContain(h.props.accessibilityRole ?? h.props.role);
  });
  it("every option is a radio; exactly the saved one is checked (Leo: Gold)", async () => {
    const r = await open(LEO);
    const options = r.view.getAllByTestId(/^registration-team-option-/);
    expect(options).toHaveLength(4);
    for (const o of options) expect(o.props.accessibilityRole ?? o.props.role).toBe("radio");
    expect(options.filter((o) => checked(o) === true).map((o) => o.props.testID)).toEqual([
      `registration-team-option-${T.gold}`,
    ]);
  });
  it("the label says the team, its count and 'now' for the current one", async () => {
    const r = await open(LEO);
    const gold = r.byTestId(`registration-team-option-${T.gold}`);
    expect(String(gold.props.accessibilityLabel ?? textOf(gold))).toMatch(
      /3rd–4th Gold.*4 players.*now/,
    );
    const navy = r.byTestId(`registration-team-option-${T.navy}`);
    expect(String(navy.props.accessibilityLabel ?? textOf(navy))).toMatch(
      /3rd–4th Navy.*5 players/,
    );
    expect(String(navy.props.accessibilityLabel ?? textOf(navy))).not.toContain("now");
  });
  it("picking moves the checked state; the 'now' marker stays on the saved team until Save", async () => {
    const r = await open(LEO);
    await press(r, `registration-team-option-${T.navy}`);
    expect(checked(r.byTestId(`registration-team-option-${T.navy}`))).toBe(true);
    expect(checked(r.byTestId(`registration-team-option-${T.gold}`))).toBe(false);
    expect(textOf(r.byTestId(`registration-team-option-${T.gold}`))).toContain("now");
    expect(textOf(r.byTestId(`registration-team-option-${T.navy}`))).not.toContain("now");
  });
  it("every option and Save team is at least 44 pt high", async () => {
    const r = await open(LEO);
    for (const o of r.view.getAllByTestId(/^registration-team-option-/))
      expect(tapSize(o).height).toBeGreaterThanOrEqual(44);
    expect(tapSize(r.byTestId("registration-team-save")).height).toBeGreaterThanOrEqual(44);
  });
  itIsAccessibleLargest("[SC-007]", "the registration view with its Team card", (o) =>
    open(LEO, o),
  );
});
