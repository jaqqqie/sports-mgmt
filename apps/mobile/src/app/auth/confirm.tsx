import { useQueryClient } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { signOut, useSession } from "@/auth/session";
import { lastRequestedEmail, routeAfterSignIn, verifyLink } from "@/auth/sign-in";
import { unregisterThisPhone } from "@/push/registration";
import { Banner, Button, Heading, Screen, Text } from "@/ui";

type Phase = "working" | "confirm_link" | "different_account" | "failed" | "offline";

/**
 * Magic-link handler (`/auth/confirm?th=<token_hash>`, contracts/links.md): signs in with the link's token
 * hash and goes on (profile setup, or `/`). Outside the signed-in/signed-out route groups on purpose: a
 * link can arrive in either state. If a different session is already on this phone, nothing is consumed
 * until the user chooses (links.md item 4). Signed out, the link is not consumed either until the user taps
 * Continue: a link sent to someone else would otherwise sign them into the sender's account (login CSRF). A used or expired link says so and goes back to the email screen.
 */
export default function Confirm() {
  const { th } = useLocalSearchParams<{ th?: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const session = useSession();
  const [phase, setPhase] = useState<Phase>("working");
  const started = useRef(false);

  const verify = useCallback(async () => {
    setPhase("working");
    if (!th) {
      setPhase("failed");
      return;
    }
    const failure = await verifyLink(th);
    if (failure === null) {
      router.replace(await routeAfterSignIn(queryClient));
    } else {
      setPhase(failure === "network" ? "offline" : "failed");
    }
  }, [th, router, queryClient]);

  useEffect(() => {
    if (started.current || session.status === "loading") return;
    started.current = true;
    // `offline` is a stored sign-in still waiting for a connection (048): someone is signed in here.
    if (session.status !== "signedOut") setPhase("different_account");
    else setPhase("confirm_link");
  }, [session.status]);

  const continueAsOther = async () => {
    await signOut("local", unregisterThisPhone);
    queryClient.clear();
    await verify();
  };

  return (
    <Screen scroll headerless>
      {phase === "working" ? (
        <>
          <Heading level="title">Signing you in</Heading>
          <Text variant="body" tone="muted" accessibilityLiveRegion="polite">
            One moment.
          </Text>
        </>
      ) : null}
      {phase === "confirm_link" ? (
        <>
          <Heading level="title">Sign in with the link from your email?</Heading>
          {lastRequestedEmail() ? (
            <Text variant="body" testID="confirm-link-email">
              {`You asked for a sign-in link for ${lastRequestedEmail()}.`}
            </Text>
          ) : null}
          <Text variant="body">
            Only continue if you just asked for a sign-in link on this phone.
          </Text>
          <Button label="Continue" onPress={() => void verify()} testID="confirm-continue" />
          <Button
            label="Cancel"
            variant="secondary"
            onPress={() => router.replace("/(auth)/sign-in")}
            testID="confirm-cancel"
          />
        </>
      ) : null}
      {phase === "different_account" ? (
        <>
          <Heading level="title">You're signed in as a different account</Heading>
          <Text variant="body">
            This link signs in whoever it was sent to. Continue to sign out here and use the link,
            or cancel to stay as you are. The link isn't used up until you continue.
          </Text>
          <Button
            label="Sign out and continue"
            onPress={() => void continueAsOther()}
            testID="confirm-continue"
          />
          <Button
            label="Cancel"
            variant="secondary"
            onPress={() => router.replace("/")}
            testID="confirm-cancel"
          />
        </>
      ) : null}
      {phase === "failed" ? (
        <>
          <Heading level="title">Link didn't work</Heading>
          <Text variant="body" testID="confirm-link-error" accessibilityRole="alert">
            This sign-in link has expired or was already used.
          </Text>
          <Button
            label="Back to sign in"
            onPress={() => router.replace("/(auth)/sign-in")}
            testID="confirm-back"
          />
        </>
      ) : null}
      {phase === "offline" ? (
        <>
          <Heading level="title">Signing you in</Heading>
          <Banner
            kind="offline"
            message="You're offline. Check your connection."
            onRetry={() => void verify()}
          />
        </>
      ) : null}
    </Screen>
  );
}
