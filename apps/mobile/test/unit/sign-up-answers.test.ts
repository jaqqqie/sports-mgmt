import { describe, expect, it } from "@jest/globals";
import {
  type Answers,
  divisionChoice,
  LET_ORG_CHOOSE,
  type OpenPage,
  requestFor,
} from "@/features/registration/signUpAnswers";
import { DIVS, leoChild, openLinkPage } from "../fake-api/registrations";

const page = (divisions: readonly unknown[] = DIVS) =>
  openLinkPage({ divisions }) as unknown as OpenPage;
const leo = leoChild() as unknown as OpenPage["children"][number];
const choose = (answers: Answers, divisions?: readonly unknown[]) =>
  divisionChoice(page(divisions), leo, answers).selected;

describe("[037] the division a parent has chosen", () => {
  it("a picked division the club has removed selects nothing, never another in its place", () => {
    const left = DIVS.filter((d) => d.id !== DIVS[1].id);
    expect(choose({ grade: "3", picked: DIVS[1].id })).toBe(DIVS[1].id);
    expect(choose({ grade: "3", picked: DIVS[1].id }, left)).toBeNull();
    expect(choose({ grade: "3", picked: LET_ORG_CHOOSE }, left)).toBe(LET_ORG_CHOOSE);
  });
});

describe("[037 A7] the request id", () => {
  let n = 0;
  const newId = () => `id-${++n}`;
  it("is kept for the same answers and new for changed ones", () => {
    const first = requestFor(undefined, { grade: "3", divisionId: "a" }, newId);
    expect(requestFor(first, { grade: "3", divisionId: "a" }, newId).id).toBe(first.id);
    expect(requestFor(first, { grade: "4", divisionId: "a" }, newId).id).not.toBe(first.id);
    expect(requestFor(first, { grade: "3", divisionId: null }, newId).id).not.toBe(first.id);
  });
});
