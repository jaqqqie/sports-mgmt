import type { LinkFee } from "@sm/contracts";
import { Card, Heading, Text } from "@/ui";
import { SIGN_UP_FEE } from "./wording";

/**
 * The Season fee card on the sign-up page (013 US1-AS7, contracts/api.md §7): the amount, and whether it is paid in the app (the org
 * can take cards) or directly to the org. It takes the place of today's "Fees are paid to <org> outside the app." line, which still
 * shows when the link has no fee.
 */
export function SignUpFeeCard({ fee, orgName }: { fee: LinkFee; orgName: string }) {
  return (
    <Card testID="signup-fee-card">
      <Heading level="heading">{SIGN_UP_FEE.heading}</Heading>
      <Text variant="title" testID="signup-fee-amount">
        {SIGN_UP_FEE.amount(fee.amountCents)}
      </Text>
      <Text tone="muted" testID="signup-fee-line">
        {fee.cardPayments ? SIGN_UP_FEE.inApp(orgName) : SIGN_UP_FEE.direct(orgName)}
      </Text>
    </Card>
  );
}
