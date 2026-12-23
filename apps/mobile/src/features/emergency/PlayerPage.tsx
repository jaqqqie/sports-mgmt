import type { EmergencyPlayer } from "@sm/contracts";
import { useEffect, useRef, useState } from "react";
import { Linking, View } from "react-native";
import { flushOpenings, recordOpening } from "@/emergency/openings";
import { formatPhoneForInput } from "@/forms/phone";
import {
  Avatar,
  Card,
  Heading,
  IconButton,
  ListCard,
  ListRow,
  ListSection,
  makeStyles,
  Placeholder,
  Text,
} from "@/ui";
import { EmergencyFrame, EmergencyState } from "./EmergencyFrame";
import { HealthCard } from "./HealthCard";
import { useEmergency, useEmergencyAdult } from "./useEmergency";
import { EMERGENCY, gradeAndAge } from "./wording";

const useStyles = makeStyles((t) => ({
  page: { gap: t.space.lg },
  who: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.md },
  name: { flex: 1, gap: t.space.xs },
}));

/** Guardians first, then the family's emergency contacts. */
const toCall = (p: EmergencyPlayer) => [
  ...p.guardians.map((g) => ({ name: g.name, role: EMERGENCY.guardian, phone: g.phone })),
  ...p.contacts.map((c) => ({ name: c.name, role: c.relationship, phone: c.phone })),
];

/**
 * The opening is saved on the phone before anything about the player shows (A5), once per time the page is opened, then
 * sent when there is a connection. True once the page may show.
 */
function useRecordedOpening(registrationId: string | null): boolean {
  const who = useEmergencyAdult();
  const started = useRef<string | null>(null);
  const [recorded, setRecorded] = useState<string | null>(null);
  useEffect(() => {
    if (!who || registrationId === null || started.current === registrationId) return;
    started.current = registrationId;
    void recordOpening(who.adultId, registrationId).then(() => {
      setRecorded(registrationId);
      if (who.online) void flushOpenings(who.adultId).catch(() => {});
    });
  }, [who, registrationId]);
  return registrationId !== null && recorded === registrationId;
}

/** Mockup C1. */
export function EmergencyPlayerPage({ registrationId }: { registrationId: string }) {
  const styles = useStyles();
  const { view, noLock } = useEmergency();
  const teams = view.status === "ready" ? view.teams : [];
  const team = teams.find((t) => t.players.some((p) => p.registrationId === registrationId));
  const player = team?.players.find((p) => p.registrationId === registrationId);
  const recorded = useRecordedOpening(player ? registrationId : null);
  const name = player ? `${player.firstName} ${player.lastName}` : "";
  const people = player ? toCall(player) : [];
  return (
    <EmergencyFrame title={team?.teamName ?? ""}>
      {view.status !== "ready" ? (
        <EmergencyState status={view.status} />
      ) : !player ? (
        <Text testID="emergency-no-player">{EMERGENCY.noPlayer}</Text>
      ) : !recorded ? (
        <Placeholder />
      ) : (
        <View testID="emergency-player" style={styles.page}>
          <View style={styles.who}>
            <Avatar
              initials={`${player.firstName.charAt(0)}${player.lastName.charAt(0)}`}
              label={name}
            />
            <View style={styles.name}>
              <Heading>{name}</Heading>
              <Text tone="muted">{gradeAndAge(player.grade, player.age)}</Text>
            </View>
          </View>
          {noLock ? <Text testID="emergency-no-lock">{EMERGENCY.noLock}</Text> : null}
          <HealthCard player={player} />
          {player.shared ? (
            <ListSection title={EMERGENCY.whoToCall}>
              {people.length === 0 ? <Text>{EMERGENCY.noNumbers}</Text> : null}
              <ListCard>
                {people.map((person, n) => (
                  <ListRow
                    // biome-ignore lint/suspicious/noArrayIndexKey: the order is fixed and two people may share a name
                    key={n}
                    title={person.name}
                    details={[`${person.role} · ${formatPhoneForInput(person.phone)}`]}
                    trailing={
                      <IconButton
                        icon="phone"
                        look="filled"
                        label={EMERGENCY.call(person.name)}
                        testID={`emergency-call-${n}`}
                        onPress={() => {
                          // The failure text would hold the number: nothing is logged.
                          void Linking.openURL(`tel:${person.phone}`).catch(() => {});
                        }}
                      />
                    }
                  />
                ))}
              </ListCard>
            </ListSection>
          ) : null}
          <Text variant="caption" tone="muted">
            {noLock ? EMERGENCY.recorded : `${EMERGENCY.offlineWorks} ${EMERGENCY.recorded}`}
          </Text>
          {view.savedAt !== null ? (
            <Text variant="caption" tone="muted" testID="emergency-updated">
              {EMERGENCY.updated(view.savedAt)}
            </Text>
          ) : null}
          <Card>
            <Text variant="caption">{EMERGENCY.notShown}</Text>
          </Card>
        </View>
      )}
    </EmergencyFrame>
  );
}
