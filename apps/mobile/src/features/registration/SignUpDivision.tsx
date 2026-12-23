import type { LinkChild } from "@sm/contracts";
import {
  divisionSummary,
  isOutsideRange,
  likelyGrades,
  SCHOOL_GRADES,
  type SchoolGrade,
  schoolYearLabel,
} from "@sm/domain";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { focusNode, useFocusWhenReady, useInitialFocus } from "@/a11y/focus";
import { JOIN } from "@/features/waitlist/wording";
import {
  Button,
  ChildMark,
  FilterButton,
  Heading,
  makeStyles,
  RadioGroup,
  RadioOption,
  Sheet,
  Text,
} from "@/ui";
import {
  type Answers,
  type Division,
  type DivisionState,
  divisionChoice,
  LET_ORG_CHOOSE,
  type OpenPage,
} from "./signUpAnswers";
import { FORM, SIGN_UP, STEPS, schoolGradeLabel } from "./wording";

const useStyles = makeStyles((t) => ({
  step: { gap: t.space.xl },
  section: { gap: t.space.sm },
  title: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.md },
  name: { flex: 1 },
  chips: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

/**
 * Step 2 (037, H-1): the child's grade for the school year the season's "as of" date falls in (three near the child's age, or any of the
 * 15 from a sheet), then every division, the matching ones first and marked, one preselected when exactly one fits.
 */
export function SignUpDivision({
  page,
  child,
  slot,
  answers,
  onChange,
}: {
  page: OpenPage;
  child: LinkChild;
  slot: number | undefined;
  answers: Answers;
  onChange: (next: Answers) => void;
}) {
  const styles = useStyles();
  const questionRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(questionRef, true);
  const [choosing, setChoosing] = useState(false);

  const name = child.firstName;
  const org = page.orgName;
  const { grade } = answers;
  const question = FORM.gradeQuestion(name, schoolYearLabel(page.season.ageAsOf));
  const near = likelyGrades(child.ageOnAsOf);
  const shown = grade === null || near.includes(grade) ? near : [...near, grade];
  const pickGrade = (g: SchoolGrade) => {
    if (g !== grade) onChange({ grade: g, picked: null });
  };

  return (
    <View style={styles.step} testID="signup-step-2">
      <View style={styles.section}>
        <Text variant="label" tone="muted">
          {STEPS.where(page.season.name, org)}
        </Text>
        <View style={styles.title}>
          {slot === undefined ? null : <ChildMark name={name} colorSlot={slot} />}
          <View style={styles.name}>
            <Heading>{STEPS.division(name)}</Heading>
          </View>
        </View>
      </View>
      <View style={styles.section}>
        <Heading ref={questionRef} level="heading" testID="register-grade">
          {question}
        </Heading>
        <View style={styles.chips}>
          {shown.map((g) => (
            <FilterButton
              key={g}
              tick
              label={schoolGradeLabel(g)}
              selected={grade === g}
              onPress={() => pickGrade(g)}
              testID={`register-grade-${g}`}
            />
          ))}
          <FilterButton
            label={FORM.otherGrade}
            selected={false}
            onPress={() => setChoosing(true)}
            testID="register-other-grade"
          />
        </View>
        <Text tone="muted">{SIGN_UP.asOf(page.season.ageAsOf)}</Text>
      </View>
      {grade === null ? null : (
        <Divisions page={page} child={child} grade={grade} answers={answers} onChange={onChange} />
      )}
      {choosing ? (
        <GradeSheet
          question={question}
          grade={grade}
          onClose={() => setChoosing(false)}
          onPick={(g) => {
            pickGrade(g);
            setChoosing(false);
            focusNode(questionRef.current);
          }}
        />
      ) : null}
    </View>
  );
}

function Divisions({
  page,
  child,
  grade,
  answers,
  onChange,
}: {
  page: OpenPage;
  child: LinkChild;
  grade: SchoolGrade;
  answers: Answers;
  onChange: (next: Answers) => void;
}) {
  const styles = useStyles();
  const name = child.firstName;
  const org = page.orgName;
  const { recommended, fits, states, orgChooses, selected, division, ordered } = divisionChoice(
    page,
    child,
    answers,
  );
  const line = child.waitlist;
  const pick = (id: string) => onChange({ grade, picked: id });
  return (
    <View style={styles.section}>
      <Heading level="heading">{FORM.divisionHeading}</Heading>
      {recommended.length === 0 ? (
        <Text testID="register-fit-note">
          {orgChooses
            ? `${FORM.noFit(grade, page.season.name)} ${FORM.orgChooses(org)}`
            : FORM.noFit(grade, page.season.name)}
        </Text>
      ) : null}
      {recommended.length > 1 && selected === null ? (
        <Text testID="register-pick-note">{FORM.several}</Text>
      ) : null}
      {line && !line.offerUntil ? (
        <Text testID="register-in-line">{JOIN.inLineAlready(name, line.divisionName)}</Text>
      ) : null}
      <RadioGroup boxed label={FORM.divisionHeading}>
        {ordered.map((d) => (
          <RadioOption
            key={d.id}
            boxed
            testID={`register-division-${d.id}`}
            label={d.name}
            caption={divisionSummary(d, page.season.ageAsOf)}
            selected={selected === d.id}
            disabled={states.get(d.id) === "full"}
            note={placesNote(d, states.get(d.id))}
            onPress={() => pick(d.id)}
            {...(fits.has(d.id)
              ? { badge: FORM.recommended, badgeTestID: `register-recommended-${d.id}` }
              : null)}
          />
        ))}
        {orgChooses ? (
          <RadioOption
            boxed
            testID={`register-division-${LET_ORG_CHOOSE}`}
            label={FORM.letOrgChoose(org)}
            selected={selected === LET_ORG_CHOOSE}
            onPress={() => pick(LET_ORG_CHOOSE)}
          />
        ) : null}
      </RadioGroup>
      {division && isOutsideRange(division, grade, child.ageOnAsOf) ? (
        <Text testID="register-offrange-note">
          {FORM.offRange(
            division.name,
            division.basis,
            division.rangeFrom,
            division.rangeTo,
            org,
            name,
          )}
        </Text>
      ) : null}
      <Text tone="muted" testID="register-move-note">
        {FORM.canMove(org, name)}
      </Text>
    </View>
  );
}

/** 050: "3 places left", or a label saying the division is full; never colour alone. */
function placesNote(d: Division, state: DivisionState | undefined) {
  const testID = `register-places-${d.id}`;
  if (state === "join") return { text: JOIN.fullWaitlist, testID, tone: "warning" as const };
  if (state === "full") return { text: JOIN.full, testID, tone: "warning" as const };
  const left = state === "open" ? d.places?.left : null;
  return left ? { text: JOIN.placesLeft(left), testID } : undefined;
}

function GradeSheet({
  question,
  grade,
  onClose,
  onPick,
}: {
  question: string;
  grade: SchoolGrade | null;
  onClose: () => void;
  onPick: (g: SchoolGrade) => void;
}) {
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useInitialFocus(titleRef);
  return (
    <Sheet testID="register-grade-sheet" onClose={onClose}>
      <Heading ref={titleRef} level="heading">
        {question}
      </Heading>
      <RadioGroup label={question}>
        {SCHOOL_GRADES.map((g) => (
          <RadioOption
            key={g}
            testID={`register-sheet-grade-${g}`}
            label={schoolGradeLabel(g)}
            selected={grade === g}
            onPress={() => onPick(g)}
          />
        ))}
      </RadioGroup>
    </Sheet>
  );
}

/** Step 2's button: nothing to continue with until a grade and a division (or "let <org> choose") are selected. */
export function ContinueButton({
  page,
  child,
  answers,
  onContinue,
}: {
  page: OpenPage;
  child: LinkChild;
  answers: Answers;
  /** The answers with the preselection made the parent's own, so a later read of the season can't change it. */
  onContinue: (settled: Answers) => void;
}) {
  const { selected } = divisionChoice(page, child, answers);
  return (
    <Button
      large
      label={STEPS.next}
      testID="register-continue"
      disabled={answers.grade === null || selected === null}
      onPress={() => onContinue({ grade: answers.grade, picked: selected })}
    />
  );
}
