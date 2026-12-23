import { useRouter } from "expo-router";
import { useState } from "react";
import { Button, Heading, Screen, Text } from "@/ui";
import { useSavedCopy } from "./useEmergency";
import { EMERGENCY } from "./wording";

/** Shown at the entry route with no connection (048): the way to the saved emergency details. */
export function OfflinePage({
  adultId,
  onRetry,
}: {
  adultId: string;
  onRetry: () => Promise<unknown>;
}) {
  const router = useRouter();
  const copy = useSavedCopy(adultId);
  const [retrying, setRetrying] = useState(false);
  // The page shows once, with its way in: nothing pops up under a finger.
  if (copy === null) return null;
  return (
    <Screen scroll headerless testID="offline-screen">
      <Heading>{EMERGENCY.offlineTitle}</Heading>
      <Text>{EMERGENCY.offlineDetail}</Text>
      {copy === "expired" ? <Text testID="emergency-expired">{EMERGENCY.expired}</Text> : null}
      {copy === "ready" ? (
        <Button
          label={EMERGENCY.title}
          testID="offline-emergency"
          onPress={() => router.push("/emergency")}
        />
      ) : null}
      <Button
        label={EMERGENCY.retry}
        variant="secondary"
        testID="offline-retry"
        loading={retrying}
        onPress={() => {
          setRetrying(true);
          void onRetry()
            .catch(() => {})
            .finally(() => setRetrying(false));
        }}
      />
    </Screen>
  );
}
