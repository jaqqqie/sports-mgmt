import { useRouter } from "expo-router";
import { type ReactNode, useEffect, useState } from "react";
import { AppState, type AppStateStatus, View } from "react-native";
import { IconButton, makeStyles, Placeholder, Screen, Text } from "@/ui";
import type { EmergencyView } from "./useEmergency";
import { EMERGENCY } from "./wording";

const useStyles = makeStyles((t) => ({
  fill: { flex: 1 },
  top: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.md },
  name: { flex: 1 },
  cover: {
    position: "absolute" as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: t.color.background,
  },
}));

/**
 * The frame of both emergency pages: Back, the team's name, and a cover whenever the app isn't active, lock on or off, so
 * the app switcher never shows a child's notes (048; iOS takes its picture at `inactive`).
 */
export function EmergencyFrame({ title, children }: { title: string; children: ReactNode }) {
  const styles = useStyles();
  const router = useRouter();
  const [appState, setAppState] = useState(AppState.currentState as AppStateStatus);
  useEffect(() => {
    const sub = AppState.addEventListener("change", setAppState);
    return () => sub.remove();
  }, []);
  return (
    <View style={styles.fill}>
      <Screen scroll headerless>
        <View style={styles.top}>
          <IconButton
            icon="back"
            label={EMERGENCY.back}
            look="surface"
            testID="emergency-back"
            onPress={() => (router.canGoBack() ? router.back() : router.replace("/"))}
          />
          <View style={styles.name}>
            <Text variant="label">{title}</Text>
          </View>
        </View>
        {children}
      </Screen>
      {appState === "inactive" || appState === "background" ? (
        <View testID="emergency-cover" style={styles.cover} />
      ) : null}
    </View>
  );
}

/** Why there is nothing to list yet. */
export function EmergencyState({ status }: { status: Exclude<EmergencyView["status"], "ready"> }) {
  if (status === "loading") return <Placeholder />;
  if (status === "no_lock") return <Text testID="emergency-no-lock">{EMERGENCY.noLock}</Text>;
  return status === "expired" ? (
    <Text testID="emergency-expired">{EMERGENCY.expired}</Text>
  ) : (
    <Text testID="emergency-unavailable">{EMERGENCY.unavailable}</Text>
  );
}
