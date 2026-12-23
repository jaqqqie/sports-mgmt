import type { EmergencyPlayer } from "@sm/contracts";
import { View } from "react-native";
import { Icon, makeStyles, Text } from "@/ui";
import { EMERGENCY } from "./wording";

const useStyles = makeStyles((t) => ({
  card: { borderRadius: t.radius.card, padding: t.space.lg, gap: t.space.sm },
  note: { backgroundColor: t.color.statusDanger },
  nothing: { backgroundColor: t.color.surface },
  notGiven: { backgroundColor: t.color.statusWarning },
  notShared: {
    backgroundColor: t.color.statusNeutral,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  head: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  title: { flex: 1 },
}));

/** A4: the red card is for a real note only; a gap must never read as "no allergies". */
export function HealthCard({ player }: { player: EmergencyPlayer }) {
  const styles = useStyles();
  if (!player.shared) {
    return (
      <View testID="emergency-not-shared" style={[styles.card, styles.notShared]}>
        <View style={styles.head}>
          <Icon name="info" />
          <View style={styles.title}>
            <Text variant="label">{EMERGENCY.notShared}</Text>
          </View>
        </View>
      </View>
    );
  }
  const { health } = player;
  if (health === null) {
    return (
      <View testID="emergency-health-not-given" style={[styles.card, styles.notGiven]}>
        <View style={styles.head}>
          <Icon name="info" color="onStatusWarning" />
          <View style={styles.title}>
            <Text variant="label" color="onStatusWarning">
              {`${EMERGENCY.healthNotes}: ${EMERGENCY.notGiven}`}
            </Text>
          </View>
        </View>
        <Text>{EMERGENCY.notGivenDetail}</Text>
      </View>
    );
  }
  if (health.nothing) {
    return (
      <View testID="emergency-health-nothing" style={[styles.card, styles.nothing]}>
        <View style={styles.head}>
          <Icon name="check" tone="success" />
          <View style={styles.title}>
            <Text variant="label">{`${EMERGENCY.healthNotes}: ${EMERGENCY.nothing}`}</Text>
          </View>
        </View>
        <Text tone="muted">{EMERGENCY.nothingDetail}</Text>
      </View>
    );
  }
  return (
    <View testID="emergency-health-note" style={[styles.card, styles.note]}>
      <View style={styles.head}>
        <Icon name="changed" color="onStatusDanger" />
        <View style={styles.title}>
          <Text variant="label" color="onStatusDanger">
            {EMERGENCY.healthNotes}
          </Text>
        </View>
      </View>
      <Text strong>{health.note}</Text>
    </View>
  );
}
