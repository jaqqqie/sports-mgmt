import { Stack } from "expo-router";
import { useStackScreenOptions } from "@/ui";

/** Link-opened routes get the tab root underneath, so Back works. */
export const unstable_settings = { initialRouteName: "index" };

/** The Activity tab's own stack: tab switching keeps it, and re-pressing the tab pops it to its root. */
export default function ActivityLayout() {
  return <Stack screenOptions={useStackScreenOptions()} />;
}
