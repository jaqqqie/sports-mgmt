import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminFailure, useAdminQueryFailure } from "@/features/admin/useAdminQueries";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { useOriginBack } from "@/features/notices/useOriginBack";
import { useRoles } from "@/features/staff/useRoles";
import { useStaffCache } from "@/features/staff/useStaff";
import { CONFIRM, INVITE_STEP2, teamPlace } from "@/features/staff/wording";
import { Button, Heading, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

/**
 * Confirm admin acceptance (US2-2, FR-016). Any admin who passed the MFA check sees who accepted (name and
 * sign-in email: the only place an email is shown) and who the invite was meant for and where it was sent,
 * then confirms or rejects. An acceptance that expired (410) can't be confirmed.
 */
export default function ConfirmAdminAcceptance() {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const orgId = useStringParam("orgId");
  const inviteId = useStringParam("inviteId");
  const originBack = useOriginBack(orgId, "index");
  const staffCache = useStaffCache(orgId);
  const { roleOf } = useRoles();
  const onFailure = useAdminFailure(orgId);
  const [expired, setExpired] = useState(false);

  const acceptance = useQuery({
    queryKey: queryKeys.adminAcceptance(inviteId),
    queryFn: () => adminApi.acceptance(inviteId),
    enabled: inviteId !== "",
    retry: retryTransient,
    // The accepter's email is not kept around: drop it as soon as the screen is gone.
    gcTime: 0,
  });
  useAdminQueryFailure(acceptance.error, orgId);

  const sentenceRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(sentenceRef, acceptance.isSuccess && !expired);

  const gone = isApiError(acceptance.error, "invite_invalid");
  const toOrg = () => router.dismissTo({ pathname: "/(tabs)/admin/[orgId]", params: { orgId } });

  const refresh = () => {
    // A staff invite also changes the Staff page, the team's staff and the seasons' team rows.
    void staffCache.staleStaff();
    void queryClient.invalidateQueries({ queryKey: [...queryKeys.org(orgId), "seasons"] });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orgActivity(orgId) });
    void queryClient.invalidateQueries({ queryKey: queryKeys.notices });
  };
  const onError = (e: unknown) => {
    if (isApiError(e, "invite_invalid")) setExpired(true);
    else if (isApiError(e, "position_taken")) {
      // Taken between load and tap: the refetched acceptance shows the head-taken state.
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminAcceptance(inviteId) });
    } else if (isApiError(e, "already_on_team") || isApiError(e, "role_retired")) {
      // Said under the sentence (reject only); nothing to do here.
    } else onFailure(e);
  };
  const confirm = useMutation({
    mutationFn: (override?: "assistant") =>
      adminApi.confirmInvite(inviteId, override ? { position: override } : undefined),
    onSuccess: (org) => {
      queryClient.setQueryData(queryKeys.org(org.id), org);
      refresh();
      toOrg();
    },
    onError,
  });
  const reject = useMutation({
    mutationFn: () => adminApi.rejectInvite(inviteId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
      refresh();
      toOrg();
    },
    onError,
  });

  const a = acceptance.data;
  const roleDef = a ? roleOf(a.role.key) : undefined;
  const accepter = a ? `${a.accepter.firstName} ${a.accepter.lastName}` : "";
  const place =
    a?.team != null
      ? teamPlace(
          (a.position?.label ?? a.role.label).toLowerCase(),
          a.position?.key ?? null,
          a.team.name,
        )
      : "";
  const sentence = a
    ? `${accepter} (${a.accepter.email}) accepted the ${a.role.label.toLowerCase()} invite for ${a.inviteeName}, sent to ${a.intendedContact.value}.${
        a.team?.usable ? ` ${CONFIRM.willJoin(accepter, place, a.team.seasonName)}` : ""
      }`
    : "";
  const busy = confirm.isPending || reject.isPending;
  const blocked = isApiError(confirm.error, "already_on_team")
    ? CONFIRM.alreadyOnTeam(accepter, a?.team?.name ?? "")
    : isApiError(confirm.error, "role_retired")
      ? INVITE_STEP2.retired(a?.role.label ?? "")
      : null;
  const noTeam = a?.team != null && !a.team.usable ? CONFIRM.noTeam(a.team.name, accepter) : null;
  const headTaken =
    a?.team?.usable && a.position && !a.position.available
      ? CONFIRM.headTaken(a.position.currentHeadName ?? "Someone", a.team.name, a.position.label)
      : null;
  // The assistant place's own label comes from the role's definition; without it the way out is to reject.
  const assistantLabel = roleDef?.positions?.assistant ?? null;
  const role = roleDef
    ? { label: roleDef.label, isAdmin: roleDef.isAdmin, needsMfa: roleDef.needsMfa }
    : null;

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: CONFIRM.title(role), ...originBack }} />
      <Heading>{CONFIRM.heading(role)}</Heading>
      {acceptance.isError && !gone ? (
        <LoadError error={acceptance.error} onRetry={() => void acceptance.refetch()} />
      ) : null}
      {gone || expired ? (
        <Text testID="admin-confirm-expired">
          This acceptance has expired or was already answered. Ask them to open the invite link
          again, or send a new invite.
        </Text>
      ) : null}
      {a && !expired ? (
        <>
          <Text ref={sentenceRef} testID="admin-confirm-sentence">
            {sentence}
          </Text>
          {blocked ? (
            <Text testID="admin-confirm-blocked">{blocked}</Text>
          ) : noTeam ? (
            <Text testID="admin-confirm-no-team">{noTeam}</Text>
          ) : headTaken ? (
            <Text testID="admin-confirm-head-taken">{headTaken}</Text>
          ) : null}
          <Text tone="muted">
            Only confirm if this is the person who was meant to be invited.{" "}
            {CONFIRM.consequence(a.organization.name, role)}
          </Text>
          <View style={styles.actions}>
            {blocked ? null : headTaken ? (
              assistantLabel === null ? null : (
                <Button
                  label={CONFIRM.asAssistant(assistantLabel)}
                  testID="admin-confirm-as-assistant"
                  loading={confirm.isPending}
                  disabled={busy}
                  onPress={() => confirm.mutate("assistant")}
                />
              )
            ) : (
              <Button
                label="Confirm"
                testID="admin-confirm-button"
                loading={confirm.isPending}
                disabled={busy}
                onPress={() => confirm.mutate(undefined)}
              />
            )}
            <Button
              variant="secondary"
              label="That’s not who I invited"
              testID="admin-reject-button"
              loading={reject.isPending}
              disabled={busy}
              onPress={() => reject.mutate()}
            />
          </View>
          <ActionError
            error={blocked || isApiError(confirm.error, "position_taken") ? null : confirm.error}
            testID="admin-confirm-error"
            onRetry={() => confirm.mutate(confirm.variables)}
          />
          <ActionError
            error={reject.error}
            testID="admin-confirm-error"
            onRetry={() => reject.mutate()}
          />
        </>
      ) : null}
    </Screen>
  );
}
