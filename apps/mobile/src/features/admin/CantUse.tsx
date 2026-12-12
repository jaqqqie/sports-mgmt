import { useRef } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { StatusBarSpacer } from "@/onboarding/StatusBarSpacer";
import { Button, Card, Heading, Screen, Text } from "@/ui";
import { biometricName } from "./wording";

export type CantUseProps = {
  /** Back to the MFA check. */
  onBack: () => void;
  /** False on a pushed page, whose native header already clears the status bar. */
  root?: boolean;
};

/**
 * Can't use the second step (US3-1, FR-010; mockup 8): no code entry. Another admin of the org resets
 * the second step, then the adult opens Admin again and sets up a new one; a sole admin asks the Sports app team.
 * Focus: the heading.
 */
export function CantUse({ onBack, root = true }: CantUseProps) {
  const headingRef = useRef(null);
  useInitialFocus(headingRef);

  return (
    <Screen scroll testID="mfa-recover">
      {root ? <StatusBarSpacer /> : null}
      <Heading ref={headingRef} testID="mfa-recover-heading" level="display">
        Can't use {biometricName()} here?
      </Heading>
      <Card testID="mfa-recover-ask-admin">
        <Heading level="heading">Ask another admin</Heading>
        <Text variant="body">
          Ask another admin of your organization to reset your second sign-in step: Admin, then your
          name, then Reset second sign-in step. It doesn't give them access to your account. Then
          open Admin again to set up {biometricName()}.
        </Text>
      </Card>
      <Card testID="mfa-recover-only-admin">
        <Heading level="heading">Are you the only admin?</Heading>
        <Text variant="body">Ask the Sports app team for help.</Text>
      </Card>
      <Button label="Back" variant="secondary" onPress={onBack} testID="mfa-recover-back" />
    </Screen>
  );
}
