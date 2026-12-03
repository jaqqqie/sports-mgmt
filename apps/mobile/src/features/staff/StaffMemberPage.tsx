import type { RoleDefinition, StaffAssignment, StaffMember } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useFocusEffect, useRouter } from "expo-router";
import { type ComponentRef, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useFocusWhenReady, useReturnFocus } from "@/a11y/focus";
import { type ApiConflict, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { adminApi } from "@/features/admin/adminApi";
import { ResetSecondStepDialog } from "@/features/admin/ResetSecondStepDialog";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { ActionError, LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { useIsScreenFocused } from "@/features/common/useIsFocused";
import { conflictText } from "@/features/seasons/wording";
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

/** A non-admin membership of the person, with its role definition and the assignments held in that role. */
type RoleCardData = {
  membershipId: string;
  role: RoleDefinition;
  secondStep: StaffMember["memberships"][number]["secondStep"];
  assignments: StaffAssignment[];
};

/** The person's non-admin memberships in the roles' order, each with the teams held in its role (non-archived seasons). */
function roleCardsOf(person: StaffMember, roles: readonly RoleDefinition[]): RoleCardData[] {
  const out: RoleCardData[] = [];
  for (const role of roles) {
    if (role.isAdmin) continue;
    for (const m of person.memberships) {
      if (m.roleKey !== role.key) continue;
      out.push({
        membershipId: m.membershipId,
        role,
        secondStep: m.secondStep,
        assignments: person.seasons.flatMap((s) =>
          s.assignments.filter((a) => a.roleKey === role.key),
        ),
      });
    }
  }
  return out;
}

type Ask = { kind: "removeAs" | "reset"; membershipId: string } | { kind: "removeAll" } | null;

/**
 * The staff member page (006 US2-5/6, 007 US4): the name heading (focus), the roles line, one card per non-admin role (an
 * org-wide role shows its description and, to an admin who manages MFA, whether the second sign-in step is set up, with
 * Reset; a team role shows its teams by season), **Remove as <role>** on each card when the person holds two or more, and
 * **Remove from staff** over every role at once.
 * Both removals ask first, naming what ends (SI-20), and send what they named (`expectedAssignmentIds`, and for Remove from
 * staff `expectedMembershipIds`): a `409 edit_conflict` refetches the person and the dialog reopens with what is current; a
 * `410` says the role or the person is gone. Remove as stays on the page, announces it and focuses the first remaining card's
 * heading. Remove from staff goes back to the opener really in the stack (the Staff page `dismissTo`, or the team page).
 * Reset (Q1) stays on the page and refetches. Role and position words come from the role definitions.
 */
export function StaffMemberPage({ orgId, adultId }: { orgId: string; adultId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const query = usePerson(orgId, adultId);
  const { query: rolesQuery, roles, roleOf } = useRoles();
  const cache = useStaffCache(orgId);
  const onFailure = useAdminFailure(orgId);
  const focused = useIsScreenFocused();
  const person = query.data;
  const nameRef = useRef<ComponentRef<typeof Heading>>(null);
  const firstCardRef = useRef<ComponentRef<typeof Heading>>(null);
  const rowRefs = useRef(new Map<string, Holder>());
  const buttonRefs = useRef(new Map<string, unknown>());
  const leaving = useRef(false);
  const [ask, setAsk] = useState<Ask>(null);
  const [focusFirstCard, setFocusFirstCard] = useState(false);
  // The line a Remove as just earned ("Removed … as registrar."), shown as status text as well as announced (US4-3).
  const [status, setStatus] = useState<string | null>(null);
  // Who changed the person's roles or teams, when a removal came back 409 (004's line, shown above the current text).
  const [changed, setChanged] = useState<ApiConflict | null>(null);
  const said = (line: string) => {
    announce(line);
    setStatus(line);
  };
  const ready = person !== undefined && rolesQuery.isSuccess;
  useFocusWhenReady(nameRef, ready);
  useRefreshOnFocus(query.refetch);
  const remember = useReturnFocus(nameRef as RefObject<unknown>);

  // Leaving the view by another tab (or anything else that takes focus away) closes a confirmation, as 002 to 006 do (spec navigation contract).
  useFocusEffect(
    useCallback(
      () => () => {
        setAsk(null);
        setChanged(null);
      },
      [],
    ),
  );

  // After Remove as, once the refetched person is on screen: focus the first remaining card's heading.
  // biome-ignore lint/correctness/useExhaustiveDependencies: `person` re-runs this when the refetched data arrives
  useEffect(() => {
    if (!focusFirstCard) return;
    setFocusFirstCard(false);
    focusNode(firstCardRef.current);
  }, [focusFirstCard, person]);

  // Where Back would land: the opener really in the stack. From the Staff page that is the Staff page (`dismissTo`
  // finds it); from a team page's sheet ("See all of …'s teams") it is that team page, which `dismissTo` the Staff page
  // would not find (it would replace this page with a Staff page that was never opened). The writer's line shows on that page.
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
  const firstName = person?.firstName ?? "";

  // The person has left staff (or never was on this org's): say so once and go back.
  const gone = isApiError(query.error, "gone");
  const handled = useRef(false);
  useEffect(() => {
    if (!gone || !focused || leaving.current || handled.current) return;
    handled.current = true;
    announce(MEMBER.notOnStaff);
    toOpener();
  }, [gone, focused, toOpener]);

  const cards = person ? roleCardsOf(person, roles) : [];
  const asked =
    ask && ask.kind !== "removeAll"
      ? cards.find((c) => c.membershipId === ask.membershipId)
      : undefined;
  const allTeams = cards.flatMap((c) => c.assignments);
  const allTeamNames = allTeams.map((a) => a.teamName);
  const withConflict = (text: string) =>
    changed ? `${conflictText(changed.changedBy, changed.changedAt)}\n\n${text}` : text;
  const orgWideLabels = cards.filter((c) => c.role.scope === "org").map((c) => c.role.label);

  const removeAs = useMutation({
    mutationFn: (card: RoleCardData) =>
      staffApi.removeRole(
        orgId,
        card.membershipId,
        card.assignments.map((a) => a.assignmentId),
      ),
    onSuccess: async (_res, card) => {
      setAsk(null);
      said(MEMBER.removedAs(fullName, card.role.label));
      await cache.removedFromStaff();
      setFocusFirstCard(true);
    },
    onError: (error, card) => {
      if (isApiError(error, "edit_conflict")) {
        setChanged(error.conflict ?? null);
        void query.refetch(); // the dialog stays open and shows what is current
      } else if (isApiError(error, "gone")) {
        setAsk(null);
        said(MEMBER.noLongerRole(fullName, card.role.label));
        void cache.removedFromStaff();
      } else {
        setAsk(null);
        onFailure(error);
      }
    },
  });

  const removeAll = useMutation({
    mutationFn: () => {
      leaving.current = true;
      return staffApi.removePersonFromStaff(orgId, adultId, {
        expectedMembershipIds: cards.map((c) => c.membershipId),
        expectedAssignmentIds: allTeams.map((a) => a.assignmentId),
      });
    },
    onSuccess: () => {
      setAsk(null);
      const line = NOTICE.removedFromStaff(fullName);
      announce(line);
      toOpener(line);
      void cache.removedFromStaff();
    },
    onError: (error) => {
      leaving.current = false;
      if (isApiError(error, "edit_conflict")) {
        setChanged(error.conflict ?? null);
        void query.refetch(); // the dialog stays open and shows the list as it is now
      } else if (isApiError(error, "gone")) {
        setAsk(null);
        leaving.current = true;
        announce(PICKER.gone(fullName));
        toOpener();
        void cache.removedFromStaff();
      } else {
        setAsk(null);
        onFailure(error);
      }
    },
  });

  const reset = useMutation({
    mutationFn: (card: RoleCardData) => adminApi.resetSecondStep(orgId, card.membershipId),
    onSuccess: async () => {
      setAsk(null);
      await cache.staleStaff();
      void queryClient.invalidateQueries({ queryKey: queryKeys.orgActivity(orgId) });
    },
    onError: (error) => {
      setAsk(null);
      onFailure(error);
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
  const buttonRef = (id: string) => (node: unknown) => {
    buttonRefs.current.set(id, node);
  };
  const cancelTo = (id: string) => {
    setAsk(null);
    setChanged(null);
    focusNode(buttonRefs.current.get(id));
  };
  const openTeam = (a: StaffAssignment, seasonId: string, opener: Holder) => {
    remember(opener as RefObject<unknown>);
    router.push({
      pathname: TEAM,
      params: { orgId, seasonId, divisionId: a.divisionId, teamId: a.teamId },
    });
  };

  const failed = [removeAll, removeAs, reset].find(
    (m) => m.error && !isApiError(m.error, "edit_conflict") && !isApiError(m.error, "gone"),
  );
  const retryFailed = () => {
    if (failed === removeAll) setAsk({ kind: "removeAll" });
    else if (failed === removeAs && removeAs.variables)
      setAsk({ kind: "removeAs", membershipId: removeAs.variables.membershipId });
    else if (failed === reset && reset.variables)
      setAsk({ kind: "reset", membershipId: reset.variables.membershipId });
  };
  const clearErrors = () => {
    setChanged(null);
    setStatus(null);
    removeAll.reset();
    removeAs.reset();
    reset.reset();
  };
  const seasonsOf = (card: RoleCardData) =>
    (person?.seasons ?? [])
      .map(({ season, assignments }) => ({
        season,
        assignments: assignments.filter((a) => a.roleKey === card.role.key),
      }))
      .filter((s) => s.assignments.length > 0);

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
          {status ? (
            <Text accessibilityLiveRegion="polite" tone="success" testID="staff-member-notice">
              {status}
            </Text>
          ) : null}
          {cards.map((card, index) => (
            <Card key={card.membershipId} testID="staff-member-role-card">
              <Heading
                {...(index === 0 ? { ref: firstCardRef } : null)}
                level="heading"
                testID="staff-member-role-heading"
              >
                {card.role.label}
              </Heading>
              {card.role.scope === "org" ? (
                <Text tone="muted" testID="staff-member-role-description">
                  {card.role.description}
                </Text>
              ) : null}
              {card.secondStep !== null ? (
                <Text testID="staff-member-second-step">
                  {card.secondStep === "set_up" ? MEMBER.secondStepSet : MEMBER.secondStepNotSet}
                </Text>
              ) : null}
              {seasonsOf(card).map(({ season, assignments }) => (
                <View key={season.id}>
                  <Text variant="label" tone="muted" testID="staff-member-season">
                    {season.name}
                  </Text>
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
                </View>
              ))}
              {person.can.resetSecondStep && card.secondStep === "set_up" ? (
                <Button
                  ref={buttonRef(`reset-${card.membershipId}`)}
                  variant="secondary"
                  label={MEMBER.reset}
                  testID="staff-member-reset"
                  onPress={() => {
                    clearErrors();
                    setAsk({ kind: "reset", membershipId: card.membershipId });
                  }}
                />
              ) : null}
              {person.can.removeRole ? (
                <Button
                  ref={buttonRef(`remove-as-${card.membershipId}`)}
                  variant="secondary"
                  label={MEMBER.removeAs(card.role.label)}
                  testID="staff-member-remove-as"
                  onPress={() => {
                    clearErrors();
                    setAsk({ kind: "removeAs", membershipId: card.membershipId });
                  }}
                />
              ) : null}
            </Card>
          ))}
          <ActionError
            error={failed?.error ?? null}
            testID="staff-member-error"
            onRetry={retryFailed}
          />
          {person.can.removeFromStaff && cards.length > 0 ? (
            <Button
              variant="danger"
              label={MEMBER.remove}
              testID="staff-member-remove"
              onPress={() => {
                clearErrors();
                setAsk({ kind: "removeAll" });
              }}
            />
          ) : null}
          <ConfirmDialog
            visible={ask?.kind === "removeAs" && asked !== undefined}
            testIDPrefix="staff-member-remove-as"
            title={asked ? MEMBER.removeAsTitle(fullName, asked.role.label) : ""}
            message={
              asked
                ? withConflict(
                    MEMBER.removeAsMessage(
                      fullName,
                      asked.assignments.map((a) => a.teamName),
                      cards.filter((c) => c !== asked).map((c) => c.role.label),
                    ),
                  )
                : ""
            }
            confirmLabel={MEMBER.removeAsConfirm}
            cancelLabel="Cancel"
            destructive
            onConfirm={() => {
              if (asked && !removeAs.isPending) removeAs.mutate(asked);
            }}
            onCancel={() => cancelTo(`remove-as-${asked?.membershipId}`)}
          />
          <ConfirmDialog
            visible={ask?.kind === "removeAll" && cards.length > 0}
            testIDPrefix="staff-member-remove"
            title={MEMBER.removeTitle(fullName)}
            message={withConflict(
              cards.length > 1
                ? MEMBER.removeAllMessage(fullName, allTeamNames, orgWideLabels)
                : removeFromStaffMessage(fullName, allTeamNames),
            )}
            confirmLabel={MEMBER.removeConfirm}
            cancelLabel="Cancel"
            destructive
            onConfirm={() => {
              if (!removeAll.isPending) removeAll.mutate();
            }}
            onCancel={() => {
              setAsk(null);
              setChanged(null);
            }}
          />
          <ResetSecondStepDialog
            visible={ask?.kind === "reset" && asked !== undefined}
            first={firstName}
            testIDPrefix="staff-member-reset"
            onConfirm={() => {
              if (asked && !reset.isPending) reset.mutate(asked);
            }}
            onCancel={() => cancelTo(`reset-${asked?.membershipId}`)}
          />
        </>
      ) : null}
    </Screen>
  );
}
