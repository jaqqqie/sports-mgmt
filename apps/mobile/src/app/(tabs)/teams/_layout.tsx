import { Stack } from "expo-router";
import { TeamsGate } from "@/features/coach/TeamsGate";
import { PageGate } from "@/features/common/PageGate";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get My teams underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/** The coach's Teams tab (038): My teams and the coach's own team pages. Shown only to an adult with a team. */
export default function TeamsLayout() {
  return (
    <Stack
      screenOptions={useStackScreenOptions()}
      screenLayout={({ children, route }) => (
        <PageGate gate={(page) => <TeamsGate root={route.name === "index"}>{page}</TeamsGate>}>
          {children}
        </PageGate>
      )}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen name="[teamId]/index" options={{ title: "" }} />
      {/* A team card's Chat (020): the room draws its own header. */}
      <Stack.Screen name="[teamId]/chat" options={{ headerShown: false }} />
      {/* Add practice and Edit event (011): full-screen forms whose Cancel closes them with `back()`. */}
      <Stack.Screen name="[teamId]/add-practice" options={{ presentation: "fullScreenModal" }} />
      <Stack.Screen
        name="[teamId]/events/[eventId]/edit"
        options={{ presentation: "fullScreenModal" }}
      />
    </Stack>
  );
}
