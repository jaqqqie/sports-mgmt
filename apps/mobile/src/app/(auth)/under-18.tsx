import { useRouter } from "expo-router";
import { useRef } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Button, Heading, Screen, Text } from "@/ui";

/**
 * The end of the under-18 path (US1-7, FR-006): nothing was created and the sign-in account is gone.
 * It lives in the signed-out group because the phone has already signed out when it shows (the
 * signed-in `(onboarding)` group is no longer reachable). "Done" returns to the email screen.
 */
export default function Under18() {
  const router = useRouter();
  const messageRef = useRef(null);
  useInitialFocus(messageRef);
  return (
    <Screen scroll>
      <StatusBarSpacer />
      <Heading level="display">You need to be 18 or older to use this app</Heading>
      <Text ref={messageRef} testID="under-18-message" variant="body">
        We haven't kept anything: no profile was made, and the sign-in we just set up for your email
        has been deleted. A parent or guardian can use the app for you.
      </Text>
      <Button
        label="Done"
        onPress={() => router.replace("/(auth)/sign-in")}
        testID="under-18-done"
      />
    </Screen>
  );
}
