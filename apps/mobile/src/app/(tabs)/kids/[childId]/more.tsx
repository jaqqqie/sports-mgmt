import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef } from "react";
import { useInitialFocus, useReturnFocus } from "@/a11y/focus";
import { useChild } from "@/features/children/useChild";
import { CHILD_PAGE } from "@/features/children/wording";
import { LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { LeaveAction } from "@/features/guardians/LeaveAction";
import { type Button, Heading, Placeholder, Row, Screen, type Text } from "@/ui";

/**
 * More options (018 FR-009): what the child page keeps one tap further, Activity (today's full Activity page) and Leave as guardian
 * (today's rules). Focus: the heading when opened; the Activity row when returned to from Activity.
 */
export default function ChildMoreOptions() {
  const childId = useStringParam("childId");
  const child = useChild(childId);
  const router = useRouter();
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const activityRef = useRef<ComponentRef<typeof Button>>(null);
  const noFallback = useRef<unknown>(null);
  const remember = useReturnFocus(noFallback as RefObject<unknown>);
  useInitialFocus(headingRef);
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: CHILD_PAGE.more }} />
      <Heading ref={headingRef} testID="child-more-heading">
        {CHILD_PAGE.more}
      </Heading>
      <Row
        ref={activityRef}
        title={CHILD_PAGE.activity}
        testID="child-more-activity"
        onPress={() => {
          remember(activityRef);
          router.push({ pathname: "/(tabs)/kids/[childId]/activity", params: { childId } });
        }}
      />
      {child.isError ? (
        <LoadError error={child.error} onRetry={() => void child.refetch()} />
      ) : null}
      {child.isPending && child.fetchStatus !== "idle" ? <Placeholder rows={1} /> : null}
      {child.data ? <LeaveAction child={child.data} /> : null}
    </Screen>
  );
}
