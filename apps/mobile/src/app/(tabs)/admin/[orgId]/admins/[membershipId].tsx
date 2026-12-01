import { possessive } from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminFailure, useOrg } from "@/features/admin/useAdminQueries";
import { ActionError, LoadError, retryTransient } from "@/features/common/errors";
import { initialsOf } from "@/features/common/format";
import { useStringParam } from "@/features/common/params";
import { Avatar, Button, Card, ConfirmDialog, Heading, makeStyles, Screen, Text } from "@/ui";

const useStyles = makeStyles((t) => ({
  header: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.md },
  headerText: { flex: 1, gap: t.space.xs },
  actions: { gap: t.space.sm },
}));

const LAST_ADMIN = "An organization needs at least one admin. Ask the Sports app team for help.";
const ERRORS = { last_admin: LAST_ADMIN } as const;

type Asking = "reset" | "remove" | "leave" | null;

/**
 * Admin detail (US2-5, US2-6, US2-7, US3-3, SI-8): who, whether their second sign-in step is set up, and the
 * actions the service allows (`can`): reset the second step of a co-admin who lost their phone, remove a
 * co-admin, or leave yourself. Each asks first. Focus: the admin's name. Back returns to the org page.
 */
export default function AdminDetail() {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const orgId = useStringParam("orgId");
  const membershipId = useStringParam("membershipId");
  const onFailure = useAdminFailure(orgId);
  const org = useOrg(orgId);
  const [asking, setAsking] = useState<Asking>(null);
  const [stale, setStale] = useState(false);
  const nameRef = useRef<ComponentRef<typeof Text>>(null);

  const detail = useQuery({
    queryKey: queryKeys.adminDetail(orgId, membershipId),
    queryFn: () => adminApi.adminDetail(orgId, membershipId),
    enabled: orgId !== "" && membershipId !== "",
    retry: retryTransient,
  });
  useFocusWhenReady(nameRef, detail.isSuccess);

  // A 404 is either "this admin is gone" (still an admin yourself) or "you are no longer an admin": the org says which.
  const notFound = isApiError(detail.error, "not_found");
  useEffect(() => {
    if (!detail.error) return;
    if (notFound) {
      adminApi.org(orgId).then(
        () => setStale(true),
        (error: unknown) => onFailure(error),
      );
    } else onFailure(detail.error);
  }, [detail.error, notFound, orgId, onFailure]);

  const orgName = org.data?.name ?? "this organization";
  const done = () => {
    setAsking(null);
    void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
    void queryClient.invalidateQueries({ queryKey: queryKeys.orgActivity(orgId) });
    router.back();
  };
  const failed = (error: unknown) => {
    setAsking(null);
    onFailure(error);
  };

  const reset = useMutation({
    mutationFn: () => adminApi.resetSecondStep(orgId, membershipId),
    onSuccess: done,
    onError: failed,
  });
  const remove = useMutation({
    mutationFn: () => adminApi.removeAdmin(orgId, membershipId),
    onSuccess: done,
    onError: failed,
  });
  const leave = useMutation({
    mutationFn: () => adminApi.leaveOrg(orgId),
    onSuccess: () => {
      setAsking(null);
      queryClient.removeQueries({ queryKey: queryKeys.org(orgId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.me });
      void queryClient.invalidateQueries({ queryKey: queryKeys.adminOrgs });
      router.navigate("/(tabs)/kids");
      announce(`You left ${orgName}`);
    },
    onError: failed,
  });

  const d = detail.data;
  const name = d ? `${d.firstName} ${d.lastName}` : "";
  const first = d?.firstName ?? "";

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Admin" }} />
      {detail.isError && !notFound ? (
        <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
      ) : null}
      {stale ? (
        <>
          <Heading testID="admin-detail-gone">This admin is no longer in the organization</Heading>
          <Button label="Back to the organization" onPress={() => router.back()} />
        </>
      ) : null}
      {d ? (
        <>
          <View style={styles.header}>
            <Avatar initials={initialsOf(name)} label={name} />
            <View style={styles.headerText}>
              <Heading ref={nameRef} testID="admin-detail-name">
                {d.isMe ? `${name} (you)` : name}
              </Heading>
              <Text tone="muted">{orgName}</Text>
            </View>
          </View>
          <Card>
            <Text testID="admin-detail-second-step">
              {d.secondStep === "set_up"
                ? "Second sign-in step: set up"
                : "Second sign-in step: not set up yet"}
            </Text>
            <Text variant="caption" tone="muted">
              {d.secondStep === "set_up"
                ? "Face ID or an authenticator app, checked each time they open Admin."
                : "They’ll set it up the next time they open Admin."}
            </Text>
          </Card>
          <View style={styles.actions}>
            {d.can.resetSecondStep ? (
              <Button
                variant="secondary"
                label="Reset second sign-in step"
                testID="admin-detail-reset"
                onPress={() => setAsking("reset")}
              />
            ) : null}
            {d.can.remove ? (
              <Button
                variant="danger"
                label={`Remove ${first} as an admin`}
                testID="admin-detail-remove"
                onPress={() => setAsking("remove")}
              />
            ) : null}
            {d.isMe ? (
              <Button
                variant="danger"
                label="Leave this organization"
                testID="admin-detail-leave"
                onPress={() => setAsking("leave")}
              />
            ) : null}
          </View>
          <ActionError
            error={reset.error ?? remove.error ?? leave.error}
            testID="admin-detail-error"
            byCode={ERRORS}
          />
          <ConfirmDialog
            visible={asking === "reset"}
            testIDPrefix="admin-detail-reset"
            title={`Reset ${possessive(first)} second sign-in step?`}
            message={`${first}’s Face ID or authenticator is removed. They set up a new second sign-in step the next time they open Admin. You get no access to their account.`}
            confirmLabel="Reset"
            cancelLabel="Cancel"
            destructive
            onConfirm={() => reset.mutate()}
            onCancel={() => setAsking(null)}
          />
          <ConfirmDialog
            visible={asking === "remove"}
            testIDPrefix="admin-detail-remove"
            title={`Remove ${first} as an admin?`}
            message={`${first} loses admin access to ${orgName} right away, on every phone. The other admins are told.`}
            confirmLabel="Remove"
            cancelLabel="Cancel"
            destructive
            onConfirm={() => remove.mutate()}
            onCancel={() => setAsking(null)}
          />
          <ConfirmDialog
            visible={asking === "leave"}
            testIDPrefix="admin-detail-leave"
            title={`Leave ${orgName}?`}
            message="You lose admin access right away. The other admins are told."
            confirmLabel="Leave"
            cancelLabel="Cancel"
            destructive
            onConfirm={() => leave.mutate()}
            onCancel={() => setAsking(null)}
          />
        </>
      ) : null}
    </Screen>
  );
}
