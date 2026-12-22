import { View } from "react-native";
import { Button, Heading, Icon, type IconName, makeStyles, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  card: {
    gap: t.space.md,
    padding: t.space.lg,
    borderRadius: t.radius.card,
    backgroundColor: t.color.emphasis,
  },
  line: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  title: { flexShrink: 1 },
  action: { flexDirection: "row" as const },
  facts: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    columnGap: t.space.lg,
    rowGap: t.space.xs,
  },
  fact: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
}));

export type StatusFact = { text: string; done: boolean };

/** The dark card at the top of the team page (040 A1, A7): the one thing to sort out, or that there is none, with the button that does it. */
export function TeamStatusCard({
  icon,
  title,
  body,
  action,
  facts = [],
}: {
  icon: Extract<IconName, "changed" | "check" | "archive">;
  title: string;
  body?: string | undefined;
  action?: { label: string; testID: string; loading?: boolean; onPress: () => void } | undefined;
  /** What is already there ("2 players") or not yet ("No players yet"). */
  facts?: readonly StatusFact[];
}) {
  const styles = useStyles();
  return (
    <View testID="team-status" style={styles.card}>
      <View style={styles.line}>
        <Icon name={icon} color="onEmphasis" />
        <View style={styles.title}>
          <Heading level="heading" color="onEmphasis" testID="team-status-title">
            {title}
          </Heading>
        </View>
      </View>
      {body ? (
        <Text variant="label" color="onEmphasisMuted" testID="team-status-body">
          {body}
        </Text>
      ) : null}
      {action ? (
        <View style={styles.action}>
          <Button
            variant="secondary"
            label={action.label}
            testID={action.testID}
            loading={action.loading ?? false}
            onPress={action.onPress}
          />
        </View>
      ) : null}
      {facts.length > 0 ? (
        <View style={styles.facts}>
          {facts.map((f) => (
            <View key={f.text} style={styles.fact}>
              <Icon name={f.done ? "check" : "info"} small color="onEmphasisMuted" />
              <Text variant="caption" color="onEmphasisMuted" testID="team-status-fact">
                {f.text}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
