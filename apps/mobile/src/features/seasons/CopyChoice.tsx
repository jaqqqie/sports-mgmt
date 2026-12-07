import type { CopySource } from "@sm/contracts";
import { divisionSummary, teamCountLabel } from "@sm/domain";
import { useState } from "react";
import { View } from "react-native";
import { AlertText } from "@/features/common/errors";
import {
  Button,
  Card,
  CheckboxRow,
  Heading,
  makeStyles,
  RadioGroup,
  RadioOption,
  Text,
} from "@/ui";
import { STEP2 } from "./wording";

const useStyles = makeStyles((t) => ({
  column: { gap: t.space.md },
  list: { gap: t.space.xs },
  row: { gap: t.space.xs / 2, paddingVertical: t.space.xs },
}));

export type CopyChoiceProps = {
  /** `GET copy-sources` items: seasons with at least one division, archived included. */
  sources: CopySource[];
  /** The chosen source id, or null for Start empty. */
  selectedId: string | null;
  /** Whose name the Copy option carries while Start empty is chosen (the preselected source). */
  defaultId: string | null;
  onSelect: (id: string | null) => void;
  /** The new season's "as of" date: copied age divisions are shown against it. */
  ageAsOf: string;
  /** "That season was deleted. Choose again." after a 410 from the source. */
  sourceGone?: boolean;
  /** One "also copy team names" choice, kept across source changes (SI-6). */
  copyTeams: boolean;
  onCopyTeamsChange: (next: boolean) => void;
};

const sourceLabel = (s: CopySource): string =>
  s.archived ? `${s.name} (${STEP2.archivedMark})` : s.name;

/**
 * Wizard step 2's choice: Copy <source>'s divisions (preselected by the screen when a source exists, SI-3) with
 * "Choose another season" and the "You'll get" preview, or Start empty. With no sources only Start empty shows,
 * with the hint that copying becomes possible once a season has divisions.
 */
export function CopyChoice({
  sources,
  selectedId,
  defaultId,
  onSelect,
  ageAsOf,
  sourceGone,
  copyTeams,
  onCopyTeamsChange,
}: CopyChoiceProps) {
  const styles = useStyles();
  const [choosing, setChoosing] = useState(false);
  const selected = sources.find((s) => s.id === selectedId) ?? null;

  const copySource = selected ?? sources.find((s) => s.id === defaultId) ?? sources[0];

  if (sources.length === 0 || copySource === undefined) {
    return (
      <View style={styles.column}>
        <RadioGroup label={STEP2.choices}>
          <RadioOption
            testID="season-new-start-empty"
            label={STEP2.startEmpty}
            selected
            onPress={() => onSelect(null)}
          />
        </RadioGroup>
        <Text tone="muted" testID="season-new-copy-none">
          {STEP2.noneToCopyHint}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.column}>
      {sourceGone ? <AlertText message={STEP2.sourceGone} testID="season-new-source-gone" /> : null}
      <RadioGroup label={STEP2.choices}>
        <RadioOption
          testID="season-new-copy"
          label={STEP2.copy(copySource.name)}
          selected={selected !== null}
          onPress={() => {
            setChoosing(false);
            onSelect(copySource.id);
          }}
        />
        <RadioOption
          testID="season-new-start-empty"
          label={STEP2.startEmpty}
          selected={selected === null}
          onPress={() => {
            setChoosing(false);
            onSelect(null);
          }}
        />
      </RadioGroup>
      <Button
        variant="secondary"
        label={STEP2.chooseAnother}
        testID="season-new-copy-choose"
        onPress={() => setChoosing((c) => !c)}
      />
      {choosing ? (
        <RadioGroup label={STEP2.chooseAnother}>
          <View style={styles.list}>
            {sources.map((s) => (
              <RadioOption
                key={s.id}
                testID="season-new-copy-source"
                label={sourceLabel(s)}
                selected={s.id === selectedId}
                onPress={() => {
                  onSelect(s.id);
                  setChoosing(false);
                }}
              />
            ))}
          </View>
        </RadioGroup>
      ) : null}
      {selected && selected.teamCount > 0 ? (
        <CheckboxRow
          testID="season-new-copy-teams"
          label={STEP2.copyTeams(selected.teamCount)}
          description={STEP2.copyTeamsHint}
          checked={copyTeams}
          onChange={onCopyTeamsChange}
        />
      ) : null}
      {selected ? (
        <Card testID="season-new-preview">
          <Heading level="heading">{STEP2.youllGet}</Heading>
          {selected.divisions.map((d) => (
            // One element per division: VoiceOver reads name and summary together, and the row's testID carries its text.
            <View key={d.name} testID="season-new-preview-row" style={styles.row} accessible>
              <Text>{d.name}</Text>
              <Text tone="muted" variant="caption">
                {copyTeams && selected.teamCount > 0
                  ? `${divisionSummary(d, ageAsOf)} · ${teamCountLabel(d.teamCount)}`
                  : divisionSummary(d, ageAsOf)}
              </Text>
            </View>
          ))}
        </Card>
      ) : null}
    </View>
  );
}
