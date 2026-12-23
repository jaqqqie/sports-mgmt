import { type ComponentRef, useCallback, useEffect, useRef } from "react";
import { View } from "react-native";
import { useInitialFocus } from "@/a11y/focus";
import { Button, Heading, makeStyles, Text } from "@/ui";
import { promptBiometrics } from "./biometrics";
import type { LockEvent } from "./machine";

const useStyles = makeStyles((t) => ({
  fill: {
    position: "absolute" as const,
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: t.color.background,
  },
  center: {
    flex: 1,
    alignSelf: "center" as const,
    width: "100%" as const,
    maxWidth: t.layout.maxContentWidth,
    justifyContent: "center" as const,
    padding: t.space.lg,
    gap: t.space.lg,
  },
}));

export type LockScreenProps = {
  status: "locked" | "fallback";
  onEvent: (event: LockEvent) => void;
  /** "Sign in with email instead": sign out on this phone and go to the email screen. */
  onUseEmail: () => void;
  /** That sign-out is running. */
  leaving?: boolean;
};

/**
 * Covers the app while it is locked. The biometric prompt starts at once (navigation contract) and
 * "Unlock" re-runs it; after the failures the machine counts, "Sign in with email instead" appears and
 * Unlock goes away: biometrics never replace sign-in (FR-004).
 */
export function LockScreen({ status, onEvent, onUseEmail, leaving = false }: LockScreenProps) {
  const styles = useStyles();
  const unlockRef = useRef<ComponentRef<typeof Button> | null>(null);
  const emailRef = useRef<ComponentRef<typeof Button> | null>(null);
  const busy = useRef(false);
  const started = useRef(false);

  const unlock = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const result = await promptBiometrics();
      onEvent(result.success ? { type: "AUTH_OK" } : { type: "AUTH_FAIL", code: result.error });
    } finally {
      busy.current = false;
    }
  }, [onEvent]);

  useEffect(() => {
    if (status === "locked" && !started.current) {
      started.current = true;
      void unlock();
    }
  }, [status, unlock]);

  useInitialFocus(status === "fallback" ? emailRef : unlockRef);

  return (
    <View testID="lock-screen" style={styles.fill}>
      <View style={styles.center}>
        <Heading level="title">Locked</Heading>
        {status === "fallback" ? (
          <>
            <Text variant="body">
              Face ID or fingerprint didn't work. Sign in with your email to see your family's
              information.
            </Text>
            <Button
              ref={emailRef}
              label="Sign in with email instead"
              onPress={onUseEmail}
              loading={leaving}
              testID="lock-use-email"
            />
          </>
        ) : (
          <>
            <Text variant="body">Unlock to see your family's information.</Text>
            <Button
              ref={unlockRef}
              label="Unlock"
              onPress={() => void unlock()}
              testID="lock-unlock"
            />
          </>
        )}
      </View>
    </View>
  );
}
