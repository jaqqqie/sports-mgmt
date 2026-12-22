import type { LinkFee } from "@sm/contracts";
import type { ReactNode } from "react";
import { View } from "react-native";
import { Icon, makeStyles, Text } from "@/ui";
import { SIGN_UP_FEE } from "./wording";

const useStyles = makeStyles((t) => ({
  note: {
    flexDirection: "row" as const,
    alignItems: "flex-start" as const,
    gap: t.space.md,
    padding: t.space.lg,
    borderRadius: t.radius.card,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  words: { flex: 1, gap: t.space.xs },
  amount: { flexDirection: "row" as const, flexWrap: "wrap" as const, columnGap: t.space.xs },
}));

/** An outlined note with a payment-card icon: what a season costs, or who to pay when no fee is set. */
export function FeeNote({ children, testID }: { children: ReactNode; testID?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.note} testID={testID}>
      <Icon name="card" />
      <View style={styles.words}>{children}</View>
    </View>
  );
}

/**
 * The season fee on the sign-up page (013 US1-AS7): the amount, and whether it is paid in the app (the org can take cards) or
 * directly to the org. With no fee set the page says today's "Fees are paid to <org> outside the app." instead.
 */
export function SignUpFeeCard({ fee, orgName }: { fee: LinkFee; orgName: string }) {
  const styles = useStyles();
  return (
    <FeeNote testID="signup-fee-card">
      <View style={styles.amount}>
        <Text variant="label">{SIGN_UP_FEE.heading}</Text>
        <Text variant="label" testID="signup-fee-amount">
          {SIGN_UP_FEE.amount(fee.amountCents)}
        </Text>
      </View>
      <Text tone="muted" testID="signup-fee-line">
        {fee.cardPayments ? SIGN_UP_FEE.inApp(orgName) : SIGN_UP_FEE.direct(orgName)}
      </Text>
    </FeeNote>
  );
}
