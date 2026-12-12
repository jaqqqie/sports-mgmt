import { useRouter } from "expo-router";
import { EmptyState } from "@/ui";
import { HOME } from "./wording";

/**
 * "No children yet" for Home and Schedule (spec US1 AS-9, US2 AS-5). Add a child switches to the Family tab and opens Add child over
 * its root, so Back from Add child lands on Family's list, not on this screen.
 */
export function NoChildren() {
  const router = useRouter();
  return (
    <EmptyState
      testID="home-no-children"
      title={HOME.noChildren}
      body={HOME.noChildrenBody}
      action={{
        label: HOME.addChild,
        onPress: () => {
          router.navigate("/(tabs)/kids");
          router.dismissAll();
          router.push("/(tabs)/kids/add");
        },
      }}
    />
  );
}
