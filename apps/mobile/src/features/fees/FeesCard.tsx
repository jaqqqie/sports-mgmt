import type { SeasonFees } from "@sm/contracts";
import { formatMoney } from "@sm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import {
  type ComponentRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { View } from "react-native";
import { focusNode } from "@/a11y/focus";
import { type ApiConflict, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { ActionError, LoadError } from "@/features/common/errors";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useNotApproved } from "@/features/start/useNotApproved";
import { NOT_APPROVED } from "@/features/start/wording";
import { Button, Card, Heading, makeStyles, Placeholder, Text } from "@/ui";
import { FEES_CARD } from "./adminWording";
import { feesApi } from "./feesApi";
import { openOnboarding } from "./openOnboarding";
import { SetFeeSheet } from "./SetFeeSheet";
import { useFeesCache, useOrgForFees, useSeasonFees } from "./useFeesQueries";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

/** What the card can say after a connect attempt: a server that took no card payments is not an error to retry. */
const CONNECT_ERRORS = {
  card_payments_unavailable: FEES_CARD.serverOff,
  not_approved: NOT_APPROVED.payments,
} as const;

/**
 * The Fees card's place on the season page: shown only to a holder of `fees.read` (`OrgDetail.permissions`), and nothing is read for anyone else.
 * The org is read here, in its own component, so that its arriving never re-renders the season page (which would refetch a season that
 * was just removed, after a 410).
 */
export function FeesCardSlot(props: Omit<Parameters<typeof FeesCard>[0], "orgName">) {
  const org = useOrgForFees(props.orgId);
  if (!org.data?.canReadFees) return null;
  return <FeesCard {...props} orgName={org.data.name} />;
}

/**
 * The Fees card on the season page (A1; US1 AS1-AS6): Stripe's state, the season fee with how many have paid, Who has paid and Set fee /
 * Change fee. Each button follows the server's `can.*`. It has its own read (R18): a placeholder inside the card while it loads, its own
 * error box with Try again, and the rest of the page is as it was. Connect Stripe and Finish Stripe setup open Stripe's hosted onboarding
 * in the in-app browser (`openOnboarding`); whatever way it closes, the card syncs with Stripe, refetches, and puts focus on "Connected"
 * or on the button that opened it (navigation.md §4). `focus` (a `stripe_return` link) scrolls to the card and focuses its heading once
 * it is shown, then `onFocused` clears the param.
 */
export function FeesCard({
  orgId,
  seasonId,
  orgName,
  rememberOpener,
  focus,
  onFocused,
  scrollToCard,
}: {
  orgId: string;
  seasonId: string;
  orgName: string;
  rememberOpener: (opener: RefObject<unknown>) => void;
  focus: boolean;
  onFocused: () => void;
  /** Scrolls the page so the card is in view (`y` is the card's offset in the page). */
  scrollToCard: (y: number) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = useSeasonFees(orgId, seasonId);
  useRefreshOnFocus(query.refetch);
  const cache = useFeesCache(orgId, seasonId);
  const data = query.data;
  const held = useNotApproved("org", orgId);

  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const connectRef = useRef<ComponentRef<typeof Button>>(null);
  const finishRef = useRef<ComponentRef<typeof Button>>(null);
  const connectedRef = useRef<ComponentRef<typeof Text>>(null);
  const whoRef = useRef<ComponentRef<typeof Button>>(null);
  const setRef = useRef<ComponentRef<typeof Button>>(null);
  /** The card's offset in the page, once laid out (the scroll to it waits for this). */
  const [top, setTop] = useState<number | null>(null);

  const [sheet, setSheet] = useState(false);
  const [conflict, setConflict] = useState<Pick<ApiConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<unknown>(null);
  /** Set when a focus move is owed once the refetched card is shown. */
  const [owed, setOwed] = useState<"onboarding" | "fee" | null>(null);

  useEffect(() => {
    if (!focus || !data || top === null) return;
    scrollToCard(top);
    focusNode(headingRef.current);
    onFocused();
  }, [focus, data, top, scrollToCard, onFocused]);

  const settled = !query.isFetching;
  useEffect(() => {
    if (owed === null || !data || !settled) return;
    if (owed === "fee") focusNode(setRef.current);
    else if (data.stripe === "connected") focusNode(connectedRef.current);
    else focusNode((data.stripe === "needs_details" ? finishRef : connectRef).current);
    setOwed(null);
  }, [owed, data, settled]);

  const connect = async () => {
    setConnecting(true);
    setConnectError(null);
    try {
      let reopened = false;
      for (;;) {
        const { url } = await feesApi.connect(orgId, seasonId);
        const { result } = await openOnboarding(url);
        if (result === "refresh" && !reopened) {
          reopened = true;
          continue;
        }
        break;
      }
      // However the browser closed, ask Stripe where the account stands, then show it.
      await feesApi.sync(orgId).catch(() => undefined);
    } catch (error) {
      setConnectError(error);
      if (isApiError(error)) cache.failure(error);
      // A stale screen: read the club again, so the button says why.
      if (isApiError(error, "not_approved"))
        void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
    } finally {
      setConnecting(false);
      await queryClient.invalidateQueries({ queryKey: queryKeys.seasonFees(orgId, seasonId) });
      setOwed("onboarding");
    }
  };

  const closeSheet = () => {
    setSheet(false);
    setOwed("fee");
  };

  const card = (body: ReactNode) => (
    <View
      onLayout={(e) => {
        setTop(e.nativeEvent.layout.y);
      }}
    >
      <Card testID="fees-card">
        <Heading ref={headingRef} level="heading" testID="fees-heading">
          {FEES_CARD.heading}
        </Heading>
        {body}
      </Card>
    </View>
  );

  if (query.isError && !data) {
    if (isApiError(query.error) && query.error.status === 404) return null;
    return card(<LoadError error={query.error} onRetry={() => void query.refetch()} />);
  }
  if (!data) return card(<Placeholder kind="card" />);

  const { fee, can } = data;
  const stripeBusy = connecting;
  const serverOff = data.stripe === "not_connected" && !can.connect && can.setFee;
  return (
    <>
      {card(
        <>
          {data.stripe === "connected" ? (
            <Text ref={connectedRef} testID="fees-connected">
              {FEES_CARD.connected}
            </Text>
          ) : data.stripe === "needs_details" ? (
            <Text testID="fees-needs-details">{FEES_CARD.needsDetails}</Text>
          ) : can.connect ? (
            <Text tone="muted" testID="fees-not-connected">
              {FEES_CARD.notConnected(orgName)}
            </Text>
          ) : null}
          {serverOff ? (
            <Text tone="muted" testID="fees-server-off">
              {FEES_CARD.serverOff}
            </Text>
          ) : null}
          {fee ? (
            <>
              <Text variant="title" testID="fees-amount">
                {formatMoney(fee.amountCents)}
              </Text>
              <Text tone="muted" testID="fees-count">
                {FEES_CARD.count(data.counts.paid, data.counts.active)}
              </Text>
            </>
          ) : null}
          {conflict ? <ConflictBanner testID="fees-conflict" conflict={conflict} /> : null}
          <View style={styles.actions}>
            {can.connect && data.stripe !== "connected" ? (
              data.stripe === "needs_details" ? (
                <Button
                  ref={finishRef}
                  label={FEES_CARD.finish}
                  testID="fees-finish-setup"
                  loading={stripeBusy}
                  disabled={held}
                  onPress={() => void connect()}
                />
              ) : (
                <Button
                  ref={connectRef}
                  label={FEES_CARD.connect}
                  testID="fees-connect"
                  loading={stripeBusy}
                  disabled={held}
                  onPress={() => void connect()}
                />
              )
            ) : null}
            {held && can.connect && data.stripe !== "connected" ? (
              <Text tone="muted" testID="not-approved-reason">
                {NOT_APPROVED.payments}
              </Text>
            ) : null}
            {can.seePayments ? (
              <Button
                ref={whoRef}
                variant="secondary"
                label={FEES_CARD.whoPaid}
                testID="fees-who-paid"
                onPress={() => {
                  rememberOpener(whoRef);
                  router.push({
                    pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/payments",
                    params: { orgId, seasonId },
                  });
                }}
              />
            ) : null}
            {can.setFee ? (
              <Button
                ref={setRef}
                variant="secondary"
                label={fee ? FEES_CARD.changeFee : FEES_CARD.setFee}
                testID="fees-set"
                onPress={() => {
                  setConflict(null);
                  setSheet(true);
                }}
              />
            ) : null}
          </View>
          <ActionError error={connectError} testID="fees-error" byCode={CONNECT_ERRORS} />
        </>,
      )}
      {sheet ? (
        <SetFeeSheet
          orgId={orgId}
          seasonId={seasonId}
          orgName={orgName}
          fees={data}
          onSaved={(saved: SeasonFees) => {
            cache.setFees(saved);
            void cache.invalidate();
            closeSheet();
          }}
          onConflict={(c) => {
            setConflict(c ?? { changedBy: null, changedAt: new Date().toISOString() });
            void cache.invalidate();
            closeSheet();
          }}
          onStale={() => {
            void cache.invalidate();
            closeSheet();
          }}
          onCancel={closeSheet}
          onFailure={cache.failure}
        />
      ) : null}
    </>
  );
}
