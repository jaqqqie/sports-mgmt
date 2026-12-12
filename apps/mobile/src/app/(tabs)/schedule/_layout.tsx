import { Stack } from "expo-router";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get the Schedule root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/** The Schedule tab's own stack (015): the list is the root; a guardian's event and team schedule open over it. */
export default function ScheduleLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* The root draws its own heading and status-bar spacer; without this the header shows the route name ("index"). */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  );
}
