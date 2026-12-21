import { Stack } from "expo-router";
import { routeSheetOptions, useStackScreenOptions } from "@/ui";

/** Link- and push-opened routes get the Chat root underneath, so Back lands on the list (plan "Flows (app)"). */
export const unstable_settings = { initialRouteName: "index" };

/** The Chat tab's own stack: tab switching keeps it, and re-pressing the tab pops it to its root (the draft is kept in `drafts.ts`). */
export default function ChatLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* The root draws its own heading, as Teams and Admin do. */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
      {/* The room draws its own header (035, G-3); a parent's event opens over it as a sheet. */}
      <Stack.Screen name="[teamId]" options={{ headerShown: false }} />
      <Stack.Screen
        name="kids/[childId]/teams/[teamId]/events/[eventId]"
        options={routeSheetOptions}
      />
      {/* The push resolver is a spinner that replaces itself with the room: no bar of its own. */}
      <Stack.Screen name="open/[postId]" options={{ headerShown: false }} />
    </Stack>
  );
}
