import { Stack } from "expo-router";
import { useStackScreenOptions } from "@/ui";

/** The Account tab's own stack: tab switching keeps it, and re-pressing the tab pops it to its root. */
export default function AccountLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* The root screen draws its own title and status-bar spacer; without this the header shows the route name ("index"). */}
      <Stack.Screen name="index" options={{ headerShown: false }} />
    </Stack>
  );
}
