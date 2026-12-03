import { Stack } from "expo-router";
import { TeamsGate } from "@/features/coach/TeamsGate";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get the Teams root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/**
 * The Teams tab's own stack (plan D19): `TeamsGate` shows the staff-alerts ask in place of it the first time this adult
 * opens Teams on this phone, if they haven't answered it. Tab switching keeps the stack; re-pressing the tab pops it to its root.
 */
export default function TeamsLayout() {
  return (
    <TeamsGate>
      <Stack screenOptions={useStackScreenOptions()}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="[teamId]" options={{ title: "" }} />
      </Stack>
    </TeamsGate>
  );
}
