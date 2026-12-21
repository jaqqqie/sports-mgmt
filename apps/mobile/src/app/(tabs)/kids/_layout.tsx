import { Stack } from "expo-router";
import { routeSheetOptions, useStackScreenOptions } from "@/ui";

/** Link-opened routes get the tab root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/** The Kids tab's own stack: tab switching keeps it, and re-pressing the tab pops it to its root. */
export default function KidsLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* The root screen draws its own title and status-bar spacer; without this the header shows the route name ("index"). */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* The two sheets are modal from the start: switching a pushed screen to `modal` from inside the screen crashed the app
          (heap corruption in react-native-screens on iOS, found by the e2e run, T035). */}
      <Stack.Screen name="[childId]/remove" options={{ presentation: "modal" }} />
      <Stack.Screen name="[childId]/hand-off" options={{ presentation: "modal" }} />
      {/* A parent's event is a sheet over the child page it was opened from (030). */}
      <Stack.Screen name="[childId]/teams/[teamId]/events/[eventId]" options={routeSheetOptions} />
      {/* The room draws its own header (035). */}
      <Stack.Screen name="chat/[teamId]" options={{ headerShown: false }} />
    </Stack>
  );
}
