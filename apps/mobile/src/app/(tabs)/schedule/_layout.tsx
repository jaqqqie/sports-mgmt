import { Stack } from "expo-router";
import { routeSheetOptions, useStackScreenOptions } from "@/ui";

/** Link-opened routes get the Schedule root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/** The Schedule tab's own stack (015): the list is the root; a guardian's event and team schedule open over it. */
export default function ScheduleLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* The root draws its own heading and status-bar spacer; without this the header shows the route name ("index"). */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* A parent's event is a sheet over the screen it was opened from (030). */}
      <Stack.Screen
        name="kids/[childId]/teams/[teamId]/events/[eventId]"
        options={routeSheetOptions}
      />
      {/* The room draws its own header (035). */}
      <Stack.Screen name="chat/[teamId]" options={{ headerShown: false }} />
    </Stack>
  );
}
