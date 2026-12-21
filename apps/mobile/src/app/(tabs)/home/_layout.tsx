import { Stack } from "expo-router";
import { routeSheetOptions, useStackScreenOptions } from "@/ui";

/** Link-opened routes (a notice, an event, a chat room) get the Home root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/**
 * The Home tab's own stack (015): Home is the root; Account (avatar), Activity (bell), a guardian's event or
 * team schedule and a chat room open over it. Account and Activity are nested stacks of their own
 * (`account/_layout`, `activity/_layout`) so a notice link can put the Activity list under the notice.
 * Tab switching keeps the stack; re-pressing the tab pops it to its root.
 */
export default function HomeLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* The root draws its own heading and status-bar spacer; without this the header shows the route name ("index"). */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* The nested stacks' screens draw their own headers; the Back button of their first screen comes from this stack. */}
      <Stack.Screen name="account" options={{ headerShown: false }} />
      <Stack.Screen name="activity" options={{ headerShown: false }} />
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
