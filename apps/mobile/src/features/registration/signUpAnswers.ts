import type {
  LinkChild,
  RegisterDetails,
  RegistrationLinkPage,
  WaiverSignatures,
} from "@sm/contracts";
import { preselect, recommendDivisions, type SchoolGrade } from "@sm/domain";

export type OpenPage = Extract<RegistrationLinkPage, { state: "open" }>;
export type Division = OpenPage["divisions"][number];
/** A step's number as shown: 1 to 4, or to 5 when the season has papers to sign. */
export type Step = 1 | 2 | 3 | 4 | 5;

/** The pages in order: the child, the division, the details (047), the papers (049, only when the season has some), the check. */
export type Stage = "season" | "division" | "details" | "sign" | "check";
/** 050: the pages of the flow, and the join page that takes the details step's place for a full division. */
export type FlowStage = Stage | "join";
export const stagesOf = (papers: boolean): readonly Stage[] =>
  papers
    ? ["season", "division", "details", "sign", "check"]
    : ["season", "division", "details", "check"];

/** "Not sure: let <org> choose", as a choice of the division list. */
export const LET_ORG_CHOOSE = "none";

/** What the parent has chosen for one child. `picked`: a division id, `LET_ORG_CHOOSE`, or null while only the preselection stands. */
export type Answers = { grade: SchoolGrade | null; picked: string | null };
export const NO_ANSWERS: Answers = { grade: null, picked: null };

/**
 * 050: what choosing a division does for this child. `offered`: their running offer, a normal sign-up. `open`: a normal sign-up.
 * `join`: full, and the child can join its line. `full`: full, and not to be picked.
 */
export type DivisionState = "open" | "offered" | "join" | "full";

export function divisionState(page: OpenPage, child: LinkChild, d: Division): DivisionState {
  if (child.waitlist?.offerUntil && child.waitlist.divisionId === d.id) return "offered";
  if (!d.places?.full) return "open";
  return page.waitlistOpen && !child.waitlist ? "join" : "full";
}

const hasPlace = (state: DivisionState): boolean => state === "open" || state === "offered";

/** The division choices for a child and grade: which match, what is selected (null: the parent must pick), and in what order. */
export function divisionChoice(page: OpenPage, child: LinkChild, answers: Answers) {
  const { grade, picked } = answers;
  const recommended =
    grade === null ? [] : recommendDivisions(page.divisions, grade, child.ageOnAsOf);
  const fits = new Set(recommended.map((d) => d.id));
  const states = new Map(page.divisions.map((d) => [d.id, divisionState(page, child, d)]));
  const placeIn = (id: string): boolean => hasPlace(states.get(id) ?? "full");
  // "Let the club choose" would sign a child up past a full division's line, or be refused. An offer is for its own
  // division only, so it doesn't count here.
  const toFamilies = (d: Division): boolean => !d.places?.full;
  const orgChooses =
    !page.signUpsClosed &&
    !(recommended.length > 0 && !recommended.some(toFamilies)) &&
    page.divisions.some(toFamilies);
  const offered = page.divisions.find((d) => states.get(d.id) === "offered");
  const pre = offered ? offered.id : grade === null ? null : preselect(recommended);
  // A full division is never chosen for the parent.
  const preselected =
    pre === "let_org_choose"
      ? orgChooses
        ? LET_ORG_CHOOSE
        : null
      : pre !== null && placeIn(pre)
        ? pre
        : null;
  // A pick the club has since removed or filled selects nothing: another division is never put in its place unasked.
  const stillThere =
    picked === LET_ORG_CHOOSE
      ? orgChooses
      : picked !== null && (states.get(picked) ?? "full") !== "full";
  const selected = picked === null ? preselected : stillThere ? picked : null;
  return {
    recommended,
    fits,
    states,
    orgChooses,
    selected,
    joining: selected !== null && states.get(selected) === "join",
    division: page.divisions.find((d) => d.id === selected) ?? null,
    ordered: [...recommended, ...page.divisions.filter((d) => !fits.has(d.id))],
  };
}

/**
 * What the check agrees to and sends: the parent's own pick while the division still exists. One that filled up meanwhile is
 * still sent, and the server's refusal says so (050).
 */
export function pickedFor(page: OpenPage, child: LinkChild, answers: Answers): string | null {
  const { picked } = answers;
  if (picked === null) return divisionChoice(page, child, answers).selected;
  return picked === LET_ORG_CHOOSE || page.divisions.some((d) => d.id === picked) ? picked : null;
}

/** The last request sent for a child: its id is used again only while the answers are the same. */
export type Tried = {
  id: string;
  grade: SchoolGrade;
  divisionId: string | null;
  details?: RegisterDetails;
  signatures?: WaiverSignatures;
};

/**
 * The id to send (ADR 0014). The same answers keep the last try's id, so a retry after a lost answer is a replay. Changed answers get a
 * new one: the server would answer the old id with "done" for the old answers. If the first try did go through, the new id is refused
 * as already registered, and the parent is told so (037 A7).
 */
export function requestFor(
  tried: Tried | undefined,
  answers: Omit<Tried, "id">,
  newId: () => string,
): Tried {
  return tried &&
    tried.grade === answers.grade &&
    tried.divisionId === answers.divisionId &&
    JSON.stringify(tried.details) === JSON.stringify(answers.details) &&
    JSON.stringify(tried.signatures) === JSON.stringify(answers.signatures)
    ? tried
    : { id: newId(), ...answers };
}
