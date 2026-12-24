import type { EditConflict, SeasonDetail, SeasonRegistration } from "@sm/contracts";
import { useMutation } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useRef, useState } from "react";
import { View } from "react-native";
import { isApiError } from "@/api/client";
import { ActionError } from "@/features/common/errors";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { shareInviteMessage } from "@/features/staff/shareInvite";
import { useNotApproved } from "@/features/start/useNotApproved";
import { NOT_APPROVED } from "@/features/start/wording";
import { Button, Card, ConfirmDialog, Heading, makeStyles, StatusLabel, Text } from "@/ui";
import { registrationApi } from "./registrationApi";
import { CARD } from "./wording";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

/**
 * The Registration card on the season page (O1; FR-011): status as text, the close date or why it closed, the counts, then the
 * buttons the server's `registration.can` allows. Open and Change close date push the sheet (the card's status is remembered as
 * the opener, so closing the sheet focuses it); Close asks first; Share opens the phone's share sheet with the line and the link.
 */
export function RegistrationCard({
  orgId,
  season,
  registration,
  rememberOpener,
}: {
  orgId: string;
  season: SeasonDetail;
  registration: SeasonRegistration;
  rememberOpener: (opener: RefObject<unknown>) => void;
}) {
  const styles = useStyles();
  const router = useRouter();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, season.id);
  const [asking, setAsking] = useState(false);
  const [conflict, setConflict] = useState<Pick<EditConflict, "changedBy" | "changedAt"> | null>(
    null,
  );
  const statusRef = useRef<ComponentRef<typeof View>>(null);
  const seeRef = useRef<ComponentRef<typeof Button>>(null);
  const { can } = registration;
  const held = useNotApproved("org", orgId);

  const close = useMutation({
    mutationFn: () =>
      registrationApi.close(orgId, season.id, { expectedVersion: registration.version }),
    onMutate: () => setConflict(null),
    onSuccess: async (updated) => {
      setAsking(false);
      await cache.changed(updated);
    },
    onError: (error) => {
      setAsking(false);
      if (isApiError(error, "edit_conflict") && error.editConflict) {
        setConflict(error.editConflict);
        cache.conflicted(error.editConflict);
      } else onFailure(error);
    },
  });

  const sheet = (mode: "open" | "close-date") => {
    rememberOpener(statusRef);
    router.push({
      pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/registration",
      params: { orgId, seasonId: season.id, mode },
    });
  };
  const ended = season.status === "ended" || registration.closedReason === "season_ended";
  const cantOpen =
    registration.state !== "open" &&
    !can.open &&
    registration.closedReason !== "season_archived" &&
    season.archived === null;

  return (
    <Card testID="registration-card">
      <Heading level="heading">{CARD.title}</Heading>
      {/* The wrapper is what a screen reader lands on when the sheet closes (`rememberOpener(statusRef)`). */}
      <View ref={statusRef} accessible accessibilityLabel={CARD.status[registration.state]}>
        <StatusLabel
          testID="registration-status"
          tone={registration.state === "open" ? "positive" : "neutral"}
          text={CARD.status[registration.state]}
        />
      </View>
      {registration.state === "open" ? (
        <Text tone="muted" testID="registration-closes">
          {CARD.closes(registration.closeDate)}
        </Text>
      ) : null}
      {registration.state === "closed" && registration.closedReason ? (
        <Text tone="muted" testID="registration-closed-reason">
          {CARD.closedReason(registration.closedReason, registration.closeDate)}
        </Text>
      ) : null}
      <Text tone="muted" testID="registration-counts">
        {CARD.counts(registration.registeredCount, registration.needsDivisionCount)}
      </Text>
      {conflict ? <ConflictBanner testID="registration-conflict" conflict={conflict} /> : null}
      <View style={styles.actions}>
        {can.open ? (
          <>
            <Button
              label={CARD.open}
              testID="registration-open"
              disabled={held}
              {...(held ? { accessibilityHint: NOT_APPROVED.signUps } : {})}
              onPress={() => sheet("open")}
            />
            {held ? (
              <Text tone="muted" testID="not-approved-reason">
                {NOT_APPROVED.signUps}
              </Text>
            ) : null}
          </>
        ) : cantOpen ? (
          <Text tone="muted" testID="registration-cant-open">
            {ended ? CARD.ended : CARD.noDivisions}
          </Text>
        ) : null}
        {can.share && registration.link ? (
          <Button
            label={CARD.share}
            testID="registration-share"
            onPress={() =>
              void shareInviteMessage(
                `${registration.shareLine ?? ""}\n${registration.link ?? ""}`.trim(),
              )
            }
          />
        ) : null}
        {can.seeRegistrations ? (
          <Button
            ref={seeRef}
            variant="secondary"
            label={CARD.see}
            testID="registration-see"
            onPress={() => {
              rememberOpener(seeRef);
              router.push({
                pathname: "/(tabs)/admin/[orgId]/seasons/[seasonId]/registrations",
                params: { orgId, seasonId: season.id },
              });
            }}
          />
        ) : null}
        {can.changeCloseDate ? (
          <Button
            variant="secondary"
            label={CARD.changeDate}
            testID="registration-change-date"
            onPress={() => sheet("close-date")}
          />
        ) : null}
        {can.close ? (
          <Button
            variant="secondary"
            label={CARD.close}
            testID="registration-close"
            onPress={() => setAsking(true)}
          />
        ) : null}
      </View>
      <ActionError error={close.error} testID="registration-error" />
      <ConfirmDialog
        visible={asking}
        testIDPrefix="registration-close"
        title={CARD.closeConfirm.title(season.name)}
        message={CARD.closeConfirm.message}
        confirmLabel={CARD.closeConfirm.confirm}
        cancelLabel="Cancel"
        onConfirm={() => close.mutate()}
        onCancel={() => setAsking(false)}
      />
    </Card>
  );
}
