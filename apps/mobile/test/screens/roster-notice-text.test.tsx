/**
 * [FR-016, US4-AS2, US5-AS2] noticeSentence for the three roster kinds and registration_moved with `fromTeamName`
 * (`@/features/notices/noticeText`; contracts/api.md "Wording > Notices"):
 *  registration_team_put_on     "Boerne Youth Chargers put Zoe on 3rd–4th Navy for Fall 2027."
 *  registration_team_moved      "Boerne Youth Chargers moved Leo from 3rd–4th Gold to 3rd–4th Navy for Fall 2027."
 *  registration_team_taken_off  "Boerne Youth Chargers took Ava off 3rd–4th Navy for Fall 2027."
 *  registration_moved + fromTeamName  009's sentence + " Ella is no longer on 3rd–4th Navy."; without it, 009's sentence alone.
 * Pure function tests. Kinds and params the contracts add (T005) are cast (`as never`) so the file compiles before then.
 * Excluded from jest and tsc until T025 lands the wording.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import { noticeSentence } from "@/features/notices/noticeText";
import { notice } from "../fixtures";

const ORG = "Boerne Youth Chargers";
const mk = (kind: string, params: Record<string, unknown>, audience = "guardian"): NoticeItem =>
  notice({
    kind: kind as never,
    audience: audience as never,
    organizationId: null,
    params: { orgName: ORG, seasonName: "Fall 2027", ...params } as never,
  });

describe("[FR-016] the three roster notices", () => {
  it("registration_team_put_on: '<org> put <child> on <team> for <season>.'", () => {
    expect(
      noticeSentence(
        mk("registration_team_put_on", { childFirstName: "Zoe", teamName: "3rd–4th Navy" }),
      ),
    ).toBe("Boerne Youth Chargers put Zoe on 3rd–4th Navy for Fall 2027.");
  });
  it("registration_team_moved names both teams", () => {
    expect(
      noticeSentence(
        mk("registration_team_moved", {
          childFirstName: "Leo",
          fromTeamName: "3rd–4th Gold",
          teamName: "3rd–4th Navy",
        }),
      ),
    ).toBe("Boerne Youth Chargers moved Leo from 3rd–4th Gold to 3rd–4th Navy for Fall 2027.");
  });
  it("registration_team_taken_off: '<org> took <child> off <team> for <season>.'", () => {
    expect(
      noticeSentence(
        mk("registration_team_taken_off", { childFirstName: "Ava", teamName: "3rd–4th Navy" }),
      ),
    ).toBe("Boerne Youth Chargers took Ava off 3rd–4th Navy for Fall 2027.");
  });
  it("none of them reads as the generic fallback", () => {
    const fallback = noticeSentence(mk("a_kind_nobody_knows", {}));
    for (const kind of [
      "registration_team_put_on",
      "registration_team_moved",
      "registration_team_taken_off",
    ]) {
      const s = noticeSentence(
        mk(kind, { childFirstName: "Zoe", teamName: "T", fromTeamName: "F" }),
      );
      expect(s).not.toBe(fallback);
      expect(s).toContain("Zoe");
    }
  });
});

describe("[US5-AS2, FR-017] registration_moved with and without fromTeamName", () => {
  it("with fromTeamName: 009's sentence, then '<child> is no longer on <team>.'", () => {
    expect(
      noticeSentence(
        mk("registration_moved", {
          childFirstName: "Ella",
          divisionName: "K–2nd",
          fromTeamName: "3rd–4th Navy",
        }),
      ),
    ).toBe(
      "Boerne Youth Chargers moved Ella to K–2nd for Fall 2027. Ella is no longer on 3rd–4th Navy.",
    );
  });
  it("without fromTeamName (a child who was on no team): 009's sentence alone", () => {
    expect(
      noticeSentence(mk("registration_moved", { childFirstName: "Leo", divisionName: "5th" })),
    ).toBe("Boerne Youth Chargers moved Leo to 5th for Fall 2027.");
  });
  it("a null fromTeamName counts as absent", () => {
    expect(
      noticeSentence(
        mk("registration_moved", {
          childFirstName: "Leo",
          divisionName: "5th",
          fromTeamName: null,
        }),
      ),
    ).toBe("Boerne Youth Chargers moved Leo to 5th for Fall 2027.");
  });
});
