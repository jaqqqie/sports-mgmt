import type { ChildDetails, LinkChild } from "@sm/contracts";
import type { ChildItem } from "@sm/domain";
import { recentlyConfirmed } from "@sm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { Button, Card, CheckboxRow, ChildMark, Heading, makeStyles, Text } from "@/ui";
import {
  askedChildItems,
  canWithhold,
  type DetailsDraft,
  formOf,
  hiddenItem,
  type ItemErrors,
  seasonOf,
  summaryOf,
} from "./detailsModel";
import { DETAILS, ITEM_LABELS } from "./detailsWording";
import { ItemFields, SeenBy } from "./ItemFields";
import { registrationApi } from "./registrationApi";
import { SeasonAnswerFields } from "./SeasonAnswerFields";
import type { OpenPage } from "./signUpAnswers";
import { STEPS } from "./wording";

const useStyles = makeStyles((t) => ({
  step: { gap: t.space.lg },
  section: { gap: t.space.sm },
  title: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.md },
  name: { flex: 1 },
}));

/**
 * Step 3 (047, A2): what is already stored about the child, then what is missing, then this season's own answers. Only the
 * address, the first emergency contact and a health answer are needed.
 */
export function SignUpDetails({
  page,
  child,
  slot,
  details,
  draft,
  errors,
  seasonErrors,
  notice,
  changed,
  onChange,
}: {
  page: OpenPage;
  child: LinkChild;
  slot: number | undefined;
  details: ChildDetails;
  draft: DetailsDraft;
  errors: ItemErrors;
  seasonErrors: Readonly<Record<string, string>>;
  /** What changed under the parent since they last looked, or what to fix. */
  notice: string | null;
  /** Items someone else changed while the parent was typing over them. */
  changed: readonly ChildItem[];
  onChange: (next: DetailsDraft) => void;
}) {
  const styles = useStyles();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);
  const name = child.firstName;
  const items = page.questions.items;
  const asked = askedChildItems(items);
  const have = (i: ChildItem) => details.items[i] !== null && !hiddenItem(details, i);
  const fresh = (i: ChildItem) =>
    recentlyConfirmed(details.items[i]?.confirmedAt ?? "", Date.now());
  const groups = [
    { title: DETAILS.have, items: asked.filter((i) => have(i) && fresh(i)) },
    { title: DETAILS.stillRight, items: asked.filter((i) => have(i) && !fresh(i)) },
    { title: DETAILS.needed, items: asked.filter((i) => !have(i)) },
  ];

  const card = (item: ChildItem) => {
    const stored = details.items[item];
    const edit = draft.edits[item];
    const withheld = item === "address" && draft.withheld && canWithhold(details);
    return (
      <Card key={item} testID={`details-item-${item}`}>
        <Text variant="label">{ITEM_LABELS[item]}</Text>
        {hiddenItem(details, item) ? (
          <Text testID={`details-${item}-hidden`}>
            {DETAILS.hidden(details.hidden?.orgNames ?? [])}
          </Text>
        ) : (
          <>
            {item === "address" ? <SeenBy names={details.seenBy} /> : null}
            {stored && !edit ? (
              <>
                <Text testID={`details-${item}-summary`}>{summaryOf(item, stored.value)}</Text>
                <Button
                  variant="secondary"
                  label={DETAILS.change}
                  accessibilityLabel={`${DETAILS.change}, ${ITEM_LABELS[item]}`}
                  testID={`details-${item}-change`}
                  onPress={() =>
                    onChange({
                      ...draft,
                      edits: {
                        ...draft.edits,
                        [item]: { version: stored.version, form: formOf(item, stored.value) },
                      },
                    })
                  }
                />
              </>
            ) : withheld ? (
              <Text tone="muted">{DETAILS.withheldNote}</Text>
            ) : (
              <>
                {changed.includes(item) && stored ? (
                  <Text testID={`details-${item}-saved-now`}>
                    {DETAILS.savedNow(summaryOf(item, stored.value))}
                  </Text>
                ) : null}
                <ItemFields
                  item={item}
                  form={edit?.form ?? formOf(item, stored?.value ?? null)}
                  errors={errors[item]}
                  onChange={(form) =>
                    onChange({
                      ...draft,
                      edits: {
                        ...draft.edits,
                        [item]: { version: edit ? edit.version : (stored?.version ?? null), form },
                      },
                    })
                  }
                />
              </>
            )}
            {item === "address" && canWithhold(details) ? (
              <CheckboxRow
                label={DETAILS.withhold}
                testID="details-withhold"
                checked={draft.withheld}
                onChange={(next) => onChange({ ...draft, withheld: next })}
              />
            ) : null}
          </>
        )}
        {item === "health" || item === "contact_1" || item === "contact_2" ? (
          <Text variant="caption" tone="muted">
            {DETAILS.coachesSee(name)}
          </Text>
        ) : null}
      </Card>
    );
  };

  const others = child.guardians.filter((g) => !g.isMe);
  return (
    <View style={styles.step} testID="signup-step-3">
      <View style={styles.section}>
        <Text variant="label" tone="muted">
          {STEPS.where(page.season.name, page.orgName)}
        </Text>
        <View style={styles.title}>
          {slot === undefined ? null : <ChildMark name={name} colorSlot={slot} />}
          <View style={styles.name}>
            <Heading ref={headingRef}>{DETAILS.title(name)}</Heading>
          </View>
        </View>
        <Text tone="muted">{DETAILS.lead}</Text>
      </View>
      {notice ? (
        <Text tone="danger" accessibilityRole="alert" testID="details-notice">
          {notice}
        </Text>
      ) : null}
      <CopyFromSibling
        page={page}
        child={child}
        details={details}
        draft={draft}
        onChange={onChange}
      />
      {groups.map((g) =>
        g.items.length === 0 ? null : (
          <View key={g.title} style={styles.section}>
            <Heading level="heading">{g.title}</Heading>
            {g.items.map(card)}
          </View>
        ),
      )}
      {items.includes("second_guardian") ? (
        <Card testID="details-second-guardian">
          <Text variant="label">{DETAILS.secondGuardian}</Text>
          {others.length > 0 ? (
            <Text>{others.map((g) => `${g.firstName} ${g.lastName}`).join(", ")}</Text>
          ) : details.hidden === null ? (
            <Text tone="muted">{DETAILS.secondGuardianNone(name)}</Text>
          ) : null}
        </Card>
      ) : null}
      <SeasonAnswerFields
        items={items}
        draft={seasonOf(details, draft)}
        errors={seasonErrors}
        onChange={(change) => onChange({ ...draft, season: { ...draft.season, ...change } })}
      />
    </View>
  );
}

/**
 * "Same as Leo's": a brother or sister's stored answers fill what this child has none of. Never the health note: one child's allergy
 * must not land on another. Read only when asked.
 */
function CopyFromSibling({
  page,
  child,
  details,
  draft,
  onChange,
}: {
  page: OpenPage;
  child: LinkChild;
  details: ChildDetails;
  draft: DetailsDraft;
  onChange: (next: DetailsDraft) => void;
}) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState<string | null>(null);
  // The read may take a moment: what was typed meanwhile is not overwritten.
  const latest = useRef(draft);
  latest.current = draft;
  const siblings = page.children.filter((c) => c.id !== child.id);

  const copy = async (sibling: LinkChild) => {
    setNote(null);
    try {
      const theirs = await queryClient.fetchQuery({
        queryKey: queryKeys.childDetails(sibling.id),
        queryFn: () => registrationApi.childDetails(sibling.id),
      });
      const edits = { ...latest.current.edits };
      let copied = 0;
      for (const item of askedChildItems(page.questions.items)) {
        if (item === "health") continue;
        const stored = theirs.items[item];
        if (!stored || details.items[item] || edits[item]) continue;
        if (hiddenItem(details, item) || hiddenItem(theirs, item)) continue;
        edits[item] = { version: null, form: formOf(item, stored.value) };
        copied += 1;
      }
      if (copied === 0) setNote(DETAILS.nothingToCopy(sibling.firstName));
      else onChange({ ...latest.current, edits });
    } catch {
      setNote(DETAILS.copyFailed);
    }
  };

  if (siblings.length === 0) return null;
  return (
    <>
      {siblings.map((s) => (
        <Button
          key={s.id}
          variant="secondary"
          label={DETAILS.sameAs(s.firstName)}
          testID={`details-same-as-${s.id}`}
          onPress={() => void copy(s)}
        />
      ))}
      {note ? (
        <Text tone="muted" accessibilityRole="alert" testID="details-copy-note">
          {note}
        </Text>
      ) : null}
    </>
  );
}
