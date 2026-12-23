import type { FeeStatus, PaymentRow, SeasonPayments } from "@sm/contracts";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, createRef, type RefObject, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { LoadError } from "@/features/common/errors";
import { isoOfDate } from "@/features/home/wording";
import { FilterButton, Heading, makeStyles, Placeholder, Row, Screen, Text } from "@/ui";
import { formatMoney, PAYMENTS, spokenMoney } from "./adminWording";
import { useSeasonPayments } from "./useFeesQueries";

const useStyles = makeStyles((t) => ({
  // The page's one emphasised block (023): the three totals.
  summary: {
    backgroundColor: t.color.emphasis,
    borderRadius: t.radius.lg,
    padding: t.space.lg,
    gap: t.space.sm,
  },
  line: { gap: t.space.xs },
  filters: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
  list: { gap: t.space.sm },
}));

type RowRef = RefObject<ComponentRef<typeof Row> | null>;
const FILTERS: readonly { status: FeeStatus; label: string }[] = [
  { status: "unpaid", label: PAYMENTS.unpaid },
  { status: "paid", label: PAYMENTS.paid },
  { status: "refunded", label: PAYMENTS.refunded },
];

const rowLine = (r: PaymentRow): string => {
  const parts: string[] = [r.divisionName ?? PAYMENTS.needsDivision];
  if (r.registrationStatus !== "active") parts.push(PAYMENTS.ended[r.registrationStatus]);
  if (r.status === "paid" && r.paidVia && r.paidOn)
    parts.push(PAYMENTS.paidHow(r.paidVia, r.paidOn));
  else if (r.status === "refunded" && r.refundedOn) parts.push(PAYMENTS.refundedOn(r.refundedOn));
  else parts.push(PAYMENTS.registered(r.registeredOn));
  // 050: the offer this sign-up came from had a last day; nothing happens by itself when it passes.
  if (r.status === "unpaid" && r.payBy)
    parts.push(
      r.payBy < isoOfDate(new Date()) ? PAYMENTS.wasDue(r.payBy) : PAYMENTS.payBy(r.payBy),
    );
  return parts.join(" · ");
};

/** The three totals as the screen reader hears them: one phrase per count ("Paid, 41, 6,150 dollars"). */
export const summarySpoken = (s: SeasonPayments["summary"]): string =>
  [
    `${PAYMENTS.paid}, ${s.paid.count}, ${spokenMoney(s.paid.totalCents)}`,
    `${PAYMENTS.unpaid}, ${s.unpaid.count}, ${spokenMoney(s.unpaid.owedCents)} owed`,
    `${PAYMENTS.refunded}, ${s.refunded.count}, ${spokenMoney(s.refunded.totalCents)}`,
  ].join(". ");

/**
 * The Payments page (A3; US1 AS15-AS18, Changed after approval 1 and 2): "{Season} payments", the three totals in the page's one
 * emphasised block, the filters Unpaid (first), Paid and Refunded, then the rows (the API's order: last name, first name). The
 * filter is screen state, so Back from a payment keeps it, and focus returns to the row that opened it (`rememberOpener`).
 * A 404 is the fees permission gone, a 410 the season gone (`useSeasonPayments`).
 */
export function PaymentsPage({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const styles = useStyles();
  const router = useRouter();
  const query = useSeasonPayments(orgId, seasonId);
  useRefreshOnFocus(query.refetch);
  const data = query.data;
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, query.isSuccess);
  const noFallback = useRef<unknown>(null);
  const rememberOpener = useReturnFocus(noFallback as RefObject<unknown>);
  const rows = useRef(new Map<string, RowRef>());
  // Screen state, so it survives a push to a payment and the pop back (this page stays mounted underneath).
  const [filter, setFilter] = useState<FeeStatus>("unpaid");

  const rowRef = (id: string): RowRef => {
    let ref = rows.current.get(id);
    if (!ref) {
      ref = createRef();
      rows.current.set(id, ref);
    }
    return ref;
  };
  const shown = data ? data.rows.filter((r) => r.status === filter) : [];
  const s = data?.summary;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Payments" }} />
      {query.isError && !data ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending ? <Placeholder /> : null}
      {data && s ? (
        <>
          <Heading ref={headingRef} testID="payments-heading">
            {PAYMENTS.heading(data.season.name)}
          </Heading>
          <View
            testID="payments-summary"
            accessible
            accessibilityLabel={summarySpoken(s)}
            style={styles.summary}
          >
            {[
              {
                label: PAYMENTS.paid,
                value: PAYMENTS.count(s.paid.count, formatMoney(s.paid.totalCents)),
              },
              {
                label: PAYMENTS.unpaid,
                value: PAYMENTS.count(s.unpaid.count, formatMoney(s.unpaid.owedCents), " owed"),
              },
              {
                label: PAYMENTS.refunded,
                value: PAYMENTS.count(s.refunded.count, formatMoney(s.refunded.totalCents)),
              },
            ].map((line) => (
              <View key={line.label} style={styles.line}>
                <Text variant="caption" color="onEmphasisMuted">
                  {line.label}
                </Text>
                <Text variant="title" color="onEmphasis">
                  {line.value}
                </Text>
              </View>
            ))}
          </View>
          <View style={styles.filters}>
            {FILTERS.map((f) => (
              <FilterButton
                key={f.status}
                testID={`payments-filter-${f.status}`}
                label={f.label}
                selected={filter === f.status}
                onPress={() => setFilter(f.status)}
              />
            ))}
          </View>
          {shown.length === 0 ? (
            <Text tone="muted" testID="payments-empty">
              {PAYMENTS.empty}
            </Text>
          ) : (
            <View style={styles.list}>
              {shown.map((r) => {
                const ref = rowRef(r.registrationId);
                return (
                  <Row
                    key={r.registrationId}
                    ref={ref}
                    testID={`payments-row-${r.registrationId}`}
                    title={`${r.child.firstName} ${r.child.lastName}`}
                    subtitle={rowLine(r)}
                    onPress={() => {
                      rememberOpener(ref as RefObject<unknown>);
                      router.push({
                        pathname:
                          "/(tabs)/admin/[orgId]/seasons/[seasonId]/payments/[registrationId]",
                        params: { orgId, seasonId, registrationId: r.registrationId },
                      });
                    }}
                  />
                );
              })}
            </View>
          )}
        </>
      ) : null}
    </Screen>
  );
}
