import { useRouter } from "expo-router";
import { type ComponentRef, useRef } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { INTENT } from "@/features/start/wording";
import { anchored, nextOnboardingRoute } from "@/onboarding/next";
import { endStartIntent, setStartIntent } from "@/onboarding/startIntent";
import { useNoBack } from "@/onboarding/useNoBack";
import { Button, Heading, Screen } from "@/ui";

/** 051 A1: asked once, right after a new profile. One tap answers; no Back. */
export default function Intent() {
  const router = useRouter();
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(headingRef);
  const { allowLeaving } = useNoBack();
  const answered = useRef(false);

  const answer = async (runs: boolean) => {
    if (answered.current) return;
    answered.current = true;
    if (runs) await setStartIntent("create");
    else await endStartIntent();
    const next = await nextOnboardingRoute();
    allowLeaving();
    router.replace(next, anchored(next) ? { withAnchor: true } : undefined);
  };

  return (
    <Screen scroll headerless>
      <Heading ref={headingRef} level="display">
        {INTENT.title}
      </Heading>
      <Button
        variant="secondary"
        large
        label={INTENT.parent}
        testID="start-intent-parent"
        onPress={() => void answer(false)}
      />
      <Button
        variant="secondary"
        large
        label={INTENT.run}
        testID="start-intent-run"
        onPress={() => void answer(true)}
      />
    </Screen>
  );
}
