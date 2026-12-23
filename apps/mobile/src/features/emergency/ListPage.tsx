import { useRouter } from "expo-router";
import { View } from "react-native";
import { Heading, ListCard, ListRow, ListSection, makeStyles, Text } from "@/ui";
import { EmergencyFrame, EmergencyState } from "./EmergencyFrame";
import { useEmergency } from "./useEmergency";
import { EMERGENCY, gradeAndAge } from "./wording";

const useStyles = makeStyles((t) => ({ list: { gap: t.space.lg } }));

/** Players by team. Nothing here says who has a health note: only openings are recorded. */
export function EmergencyListPage({ teamId }: { teamId?: string | undefined }) {
  const styles = useStyles();
  const router = useRouter();
  const { view, noLock } = useEmergency();
  const teams =
    view.status === "ready" ? view.teams.filter((t) => !teamId || t.teamId === teamId) : [];
  const only = teamId ? teams[0] : undefined;
  return (
    <EmergencyFrame title={only?.teamName ?? ""}>
      <Heading>{EMERGENCY.title}</Heading>
      {view.status !== "ready" ? (
        <EmergencyState status={view.status} />
      ) : (
        <>
          {noLock ? <Text testID="emergency-no-lock">{EMERGENCY.noLock}</Text> : null}
          {teams.length === 0 ? (
            <Text testID="emergency-empty">{EMERGENCY.empty}</Text>
          ) : (
            <View testID="emergency-list" style={styles.list}>
              {teams.map((team) => (
                <ListSection key={team.teamId} title={team.teamName}>
                  {team.players.length === 0 ? <Text>{EMERGENCY.noPlayers}</Text> : null}
                  <ListCard>
                    {team.players.map((p) => (
                      <ListRow
                        key={p.registrationId}
                        testID="emergency-player-row"
                        title={`${p.firstName} ${p.lastName}`}
                        details={[gradeAndAge(p.grade, p.age)]}
                        onPress={() =>
                          router.push({
                            pathname: "/emergency/[registrationId]",
                            params: { registrationId: p.registrationId },
                          })
                        }
                      />
                    ))}
                  </ListCard>
                </ListSection>
              ))}
            </View>
          )}
          {view.savedAt !== null ? (
            <Text variant="caption" tone="muted" testID="emergency-updated">
              {EMERGENCY.updated(view.savedAt)}
            </Text>
          ) : null}
        </>
      )}
    </EmergencyFrame>
  );
}
