import { chatTagLabel } from "@sm/domain";
import { ScrollView } from "react-native";
import { makeStyles, Tappable, Text } from "@/ui";
import type { ChatPeopleData } from "./chatApi";

const useStyles = makeStyles((t) => ({
  list: {
    maxHeight: t.size.minTapTarget * 4,
    backgroundColor: t.color.surface,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
    paddingHorizontal: t.space.md,
  },
}));

export type Person = ChatPeopleData["coaches"][number];

/** The people an @ can name, in the picker's order: coaches, then admins who have posted, then guardians (spec US3-1). */
export function mentionCandidates(people: ChatPeopleData, meId: string | null): Person[] {
  return [...people.coaches, ...people.admins, ...people.families].filter(
    (p) => p.adultId !== meId,
  );
}

/** Whether `query` (what follows the "@") picks `name`: any word of the name starts with it, ignoring case. */
export const matchesMention = (name: string, query: string): boolean => {
  const q = query.toLowerCase();
  return (
    q === "" ||
    name
      .toLowerCase()
      .split(/\s+/)
      .some((w) => w.startsWith(q))
  );
};

/** The list that opens above the composer on "@" (spec US3-1): `<Name>, <tag>` ("Parent" for a family member). */
export function MentionPicker({
  options,
  onPick,
}: {
  options: Person[];
  onPick: (p: Person) => void;
}) {
  const styles = useStyles();
  if (options.length === 0) return null;
  return (
    <ScrollView style={styles.list} testID="chat-picker" keyboardShouldPersistTaps="handled">
      {options.map((p) => {
        const line = `${p.name}, ${chatTagLabel(p)}`;
        return (
          <Tappable
            key={p.adultId}
            label={line}
            onPress={() => onPick(p)}
            testID={`chat-picker-option-${p.adultId}`}
          >
            <Text>{line}</Text>
          </Tappable>
        );
      })}
    </ScrollView>
  );
}
