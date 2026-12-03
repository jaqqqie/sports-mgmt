import type { StaffAssignment, StaffMember } from "@sm/contracts";
import { useMutation } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { announce } from "@/a11y/announce";
import { useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { ActionError, LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { useIsScreenFocused } from "@/features/common/useIsFocused";
import { Button, Card, ConfirmDialog, Heading, ListItem, Screen, Text } from "@/ui";
import { staffApi } from "./staffApi";
import { postStaffNotice } from "./staffNotice";
import { postTeamNotice } from "./teamNotice";
import { useRoles } from "./useRoles";
import { usePerson, useStaffCache } from "./useStaff";
import {
  MEMBER,
  NOTICE,
  PICKER,
  personRolesLine,
  positionLabel,
  removeFromStaffMessage,
} from "./wording";

type Holder = { current: unknown };
const TEAM = "/(tabs)/admin/[orgId]/seasons/[seasonId]/divisions/[divisionId]/teams/[teamId]";
const STAFF_PATH = "/(tabs)/admin/[orgId]/staff";

/**
 * What Remove from staff ends: the person's first non-admin membership by the roles' order, and the teams they hold in
 * that role (non-archived seasons). `null` when they have no such membership.
 */
function removalTarget(
  person: StaffMember,
  roles: readonly { key: string; isAdmin: boolean }[],
): { membershipId: string; assignments: StaffAssignment[] } | null {
  const order = (roleKey: string) => {
    const i = roles.findIndex((r) => r.key === roleKey);
    return i === -1 ? roles.length : i;
  };
  const isAdmin = (roleKey: string) => roles.find((r) => r.key === roleKey)?.isAdmin === true;
  const membership = [...person.memberships]
    .filter((m) => !isAdmin(m.roleKey))
    .sort((a, b) => order(a.roleKey) - order(b.roleKey))[0];
  if (!membership) return null;
  return {
    membershipId: membership.membershipId,
    assignments: person.seasons.flatMap((s) =>
      s.assignments.filter((a) => a.roleKey === membership.roleKey),
    ),
  };
}

/**
 * The staff member page (006 US2-5/6): the name heading (focus), the roles line, the teams by season, and Remove from
 * staff. Remove asks first, naming the person and the teams (SI-20), and sends those teams (`expectedAssignmentIds`): a
 * `409 edit_conflict` refetches the person and the dialog reopens with the new list; `410` says they have left and
 * goes back. Success `dismissTo` the Staff page with the notice. The membership removed is the person's first
 * non-admin one by the roles' order (006b revisits this). Role and position words come from the role definitions.
 */
export function StaffMemberPage({ orgId, adultId }: { orgId: string; adultId: string }) {
  const router = useRouter();
  const query = usePerson(orgId, adultId);
  const { query: rolesQuery, roles, roleOf } = useRoles();
  const cache = useStaffCache(orgId);
  const onFailure = useAdminFailure(orgId);
  const focused = useIsScreenFocused();
  const person = query.data;
  const nameRef = useRef<ComponentRef<typeof Heading>>(null);
  const rowRefs = useRef(new Map<string, Holder>());
  const leaving = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const ready = person !== undefined && rolesQuery.isSuccess;
  useFocusWhenReady(nameRef, ready);
  useRefreshOnFocus(query.refetch);
  const remember = useReturnFocus(nameRef as RefObject<unknown>);

  // Where Back would land: the opener really in the stack. From the Staff page that is the Staff page (`dismissTo` finds
  // it); from a team page's sheet ("See all of …'s teams") it is that team page, which `dismissTo` the Staff page would
  // not find (it would replace this page with a Staff page that was never opened). The writer's line shows on that page.
  const origin = useStringParam("origin");
  const fromTeamId = useStringParam("teamId");
  const toOpener = useCallback(
    (line?: string) => {
      if (origin === "team") {
        if (line && fromTeamId) postTeamNotice(fromTeamId, line);
        router.back();
      } else {
        if (line) postStaffNotice(orgId, line);
        router.dismissTo({ pathname: STAFF_PATH, params: { orgId } });
      }
    },
    [origin, fromTeamId, orgId, router],
  );
  const fullName = person ? `${person.firstName} ${person.lastName}` : "";

  // The person has left staff (or never was on this org's): say so once and go back.
  const gone = isApiError(query.error, "gone");
  const handled = useRef(false);
  useEffect(() => {
    if (!gone || !focused || leaving.current || handled.current) return;
    handled.current = true;
    announce(MEMBER.notOnStaff);
    toOpener();
  }, [gone, focused, toOpener]);

  const target = person ? removalTarget(person, roles) : null;
  const teamNames = target?.assignments.map((a) => a.teamName) ?? [];

  const remove = useMutation({
    mutationFn: () => {
      if (!target) throw new Error("nothing to remove");
      leaving.current = true;
      return staffApi.removeFromStaff(
        orgId,
        target.membershipId,
        target.assignments.map((a) => a.assignmentId),
      );
    },
    onSuccess: () => {
      setConfirming(false);
      const line = NOTICE.removedFromStaff(fullName);
      announce(line);
      toOpener(line);
      void cache.removedFromStaff();
    },
    onError: (error) => {
      leaving.current = false;
      if (isApiError(error, "edit_conflict")) {
        void query.refetch(); // the dialog stays open and shows the list as it is now
      } else if (isApiError(error, "gone")) {
        setConfirming(false);
        leaving.current = true;
        announce(PICKER.gone(fullName));
        toOpener();
        void cache.removedFromStaff();
      } else {
        setConfirming(false);
        onFailure(error);
      }
    },
  });

  const rowRef = (id: string): Holder => {
    let h = rowRefs.current.get(id);
    if (!h) {
      h = { current: null };
      rowRefs.current.set(id, h);
    }
    return h;
  };
  const openTeam = (a: StaffAssignment, seasonId: string, opener: Holder) => {
    remember(opener as RefObject<unknown>);
    router.push({
      pathname: TEAM,
      params: { orgId, seasonId, divisionId: a.divisionId, teamId: a.teamId },
    });
  };
  const ownError =
    isApiError(remove.error, "edit_conflict") || isApiError(remove.error, "gone")
      ? null
      : remove.error;

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: fullName || "Staff" }} />
      {query.isError && !gone ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {person && rolesQuery.isSuccess ? (
        <>
          <Heading ref={nameRef} level="display" testID="staff-member-name">
            {fullName}
          </Heading>
          <Text tone="muted" testID="staff-member-roles">
            {personRolesLine(person.memberships, roles)}
          </Text>
          {person.seasons.map(({ season, assignments }) => (
            <Card key={season.id}>
              <Heading level="heading" testID="staff-member-season">
                {season.name}
              </Heading>
              {assignments.map((a) => {
                const h = rowRef(a.assignmentId);
                return (
                  <ListItem
                    key={a.assignmentId}
                    ref={(n) => {
                      h.current = n;
                    }}
                    testID="staff-member-team-row"
                    title={`${a.teamName} · ${positionLabel(roleOf(a.roleKey), a.position)}`}
                    onPress={() => openTeam(a, season.id, h)}
                  />
                );
              })}
            </Card>
          ))}
          <ActionError
            error={ownError}
            testID="staff-member-error"
            onRetry={() => setConfirming(true)}
          />
          {person.can.removeFromStaff && target ? (
            <Button
              variant="danger"
              label={MEMBER.remove}
              testID="staff-member-remove"
              onPress={() => {
                remove.reset();
                setConfirming(true);
              }}
            />
          ) : null}
          <ConfirmDialog
            visible={confirming && target !== null}
            testIDPrefix="staff-member-remove"
            title={MEMBER.removeTitle(fullName)}
            message={removeFromStaffMessage(fullName, teamNames)}
            confirmLabel={MEMBER.removeConfirm}
            cancelLabel="Cancel"
            destructive
            onConfirm={() => {
              if (!remove.isPending) remove.mutate();
            }}
            onCancel={() => setConfirming(false)}
          />
        </>
      ) : null}
    </Screen>
  );
}
