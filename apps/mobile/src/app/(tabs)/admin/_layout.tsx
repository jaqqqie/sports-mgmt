import { Stack } from "expo-router";
import { AdminGate } from "@/features/admin/AdminGate";
import { TabPageContext } from "@/features/adminMode/tabPage";
import { firstPageOf, TABS } from "@/features/adminMode/tabs";
import { PageGate } from "@/features/common/PageGate";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get the Season screen underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/**
 * Admin mode's one stack (038; the folder is still `admin`, ADR 0021). Its root is the Season screen, or a league-only admin's league.
 * The other tabs' first pages sit right on the root (`adminMode/tabs.ts`): there they draw their own header and switch without a slide;
 * the same page opened from another page is an ordinary pushed page with Back. Every page wears the admin-updates ask (`AdminGate`).
 */
export default function AdminLayout() {
  return (
    <Stack
      screenOptions={useStackScreenOptions()}
      screenLayout={({ children, route, navigation }) => {
        const tab = firstPageOf(navigation.getState(), route.key);
        return (
          <PageGate gate={(page) => <AdminGate root={tab !== null}>{page}</AdminGate>}>
            <TabPageContext.Provider value={tab}>{children}</TabPageContext.Provider>
          </PageGate>
        );
      }}
    >
      {TABS.map(({ route: name }) => (
        <Stack.Screen
          key={name}
          name={name}
          options={({ navigation, route }) =>
            firstPageOf(navigation.getState(), route.key) === null
              ? {}
              : { headerShown: false, animation: "none", gestureEnabled: false }
          }
        />
      ))}
      <Stack.Screen
        name="[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]/chat"
        options={{ headerShown: false }}
      />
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
  );
}
