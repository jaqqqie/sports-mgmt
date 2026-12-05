/**
 * [FR-019, US1-AS7, US2-AS4, US3-AS1, US3-AS3] noticeSentence for the five registration kinds (`@/features/notices/noticeText`, data-model §5):
 *  registration_made       "Priya Ortega registered Leo for Fall 2027 with Boerne Youth Chargers."
 *  registration_withdrawn  "Sam Ortega withdrew Sofia from Fall 2027 with Boerne Youth Chargers."
 *  registration_placed     "Boerne Youth Chargers placed Mia in 6th for Fall 2027."
 *  registration_moved      "Boerne Youth Chargers moved Leo to 5th for Fall 2027."
 *  registration_removed    "Boerne Youth Chargers removed Sofia’s registration for Fall 2027."
 * Pure function tests (no screen, no fake API). Kinds and params the contracts add in T002 are cast (`as never`) so the file compiles before then.
 */
import { describe, expect, it } from "@jest/globals";
import type { NoticeItem } from "@sm/contracts";
import { noticeSentence } from "@/features/notices/noticeText";
import { notice } from "../fixtures";

const ORG = "Boerne Youth Chargers";
const reg = (kind: string, params: Record<string, unknown>): NoticeItem =>
  notice({
    kind: kind as never,
    audience: "guardian",
    organizationId: null,
    params: { orgName: ORG, seasonName: "Fall 2027", ...params } as never,
  });

describe("the five registration notices", () => {
  it("registration_made names the guardian, the child, the season and the org", () => {
    expect(
      noticeSentence(
        reg("registration_made", { actorName: "Priya Ortega", childFirstName: "Leo" }),
      ),
    ).toBe("Priya Ortega registered Leo for Fall 2027 with Boerne Youth Chargers.");
  });
  it("registration_withdrawn", () => {
    expect(
      noticeSentence(
        reg("registration_withdrawn", { actorName: "Sam Ortega", childFirstName: "Sofia" }),
      ),
    ).toBe("Sam Ortega withdrew Sofia from Fall 2027 with Boerne Youth Chargers.");
  });
  it("registration_placed and registration_moved are told by the org, naming the division", () => {
    expect(
      noticeSentence(reg("registration_placed", { childFirstName: "Mia", divisionName: "6th" })),
    ).toBe("Boerne Youth Chargers placed Mia in 6th for Fall 2027.");
    expect(
      noticeSentence(reg("registration_moved", { childFirstName: "Leo", divisionName: "5th" })),
    ).toBe("Boerne Youth Chargers moved Leo to 5th for Fall 2027.");
  });
  it("registration_removed uses the possessive and names no admin", () => {
    expect(noticeSentence(reg("registration_removed", { childFirstName: "Sofia" }))).toBe(
      "Boerne Youth Chargers removed Sofia’s registration for Fall 2027.",
    );
    expect(noticeSentence(reg("registration_removed", { childFirstName: "Lucas" }))).toBe(
      "Boerne Youth Chargers removed Lucas’ registration for Fall 2027.",
    );
  });
  it("none of them reads as the generic fallback, whatever the audience", () => {
    for (const kind of [
      "registration_made",
      "registration_withdrawn",
      "registration_placed",
      "registration_moved",
      "registration_removed",
    ])
      expect(
        noticeSentence(reg(kind, { actorName: "A B", childFirstName: "Leo", divisionName: "5th" })),
      ).not.toMatch(/something|updated|changed/i);
  });
});
