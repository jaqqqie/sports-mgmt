import { Stack } from "expo-router";
import { AdminGate } from "@/features/admin/AdminGate";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get the Admin root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/**
 * The Admin tab's own stack, behind the MFA gate (research R14): the gate shows setup, the check or "can't use" in
 * place of the stack until it is satisfied, so every Admin destination, including one opened from a notice or
 * a push, passes it first. Tab switching keeps the stack; re-pressing the tab pops it to its root.
 */
export default function AdminLayout() {
  return (
    <AdminGate>
      <Stack screenOptions={useStackScreenOptions()}>
        {/* The root draws its own title and status-bar spacer; without this the header shows the route name ("index"). */}
        <Stack.Screen name="index" options={{ headerShown: false }} />
        {/* The Open registration / Change close date sheet is modal from the start (as Kids' sheets: switching a pushed screen to
            `modal` from inside the screen crashed the app, T035). */}
        <Stack.Screen
          name="[orgId]/seasons/[seasonId]/registration"
          options={{ presentation: "modal" }}
        />
        {/* Add players (010) covers the team page: a full-screen picker whose Cancel closes it with `back()`. */}
        <Stack.Screen
          name="[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-players"
          options={{ presentation: "fullScreenModal" }}
        />
        {/* Add event and Edit event (011): full-screen forms over the team page and the event page; Cancel closes them with `back()`. */}
        <Stack.Screen
          name="[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/add-event"
          options={{ presentation: "fullScreenModal" }}
        />
        <Stack.Screen
          name="[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/events/[eventId]/edit"
          options={{ presentation: "fullScreenModal" }}
        />
      </Stack>
    </AdminGate>
  );
}
