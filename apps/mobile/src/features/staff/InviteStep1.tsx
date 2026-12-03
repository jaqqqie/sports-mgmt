import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { Button, Heading, RadioGroup, RadioOption, Screen } from "@/ui";
import { chooseDraftRole, clearInviteDraft } from "./inviteDraft";
import { useRoles } from "./useRoles";
import { INVITE_STEP1 } from "./wording";

/**
 * Invite staff, step 1 (US1-1, FR-013): "What will they do?" lists the roles an admin may invite now (invitable, not
 * retired) in the definitions' order, each with its label and its description (read with the option). Next goes to 002's
 * admin form for an org-scoped role, or to step 2 for a team-scoped one; the role key is only ever passed along, never
 * read (FR-003, SC-005). Cancel closes without asking: nothing is saved yet. The screen stays in the stack under step 2,
 * so Back keeps the choice and what was typed (`inviteDraft`); choosing another role resets the role's fields.
 */
export function InviteStep1() {
  const router = useRouter();
  const orgId = useStringParam("orgId");
  const seasonId = useStringParam("seasonId");
  const { query, invitable } = useRoles();
  const [chosen, setChosen] = useState<string | null>(null);
  const titleRef = useRef<ComponentRef<typeof Heading>>(null);
  useInitialFocus(titleRef);
  // Opening step 1 starts a new invite: nothing typed in an earlier flow carries over.
  useEffect(() => clearInviteDraft(orgId), [orgId]);

  const role = invitable.find((r) => r.key === chosen);
  const next = () => {
    if (!role) return;
    chooseDraftRole(orgId, role.key); // a different role than the one typed for resets the role's fields
    if (role.scope === "org") {
      router.push({
        pathname: "/(tabs)/admin/[orgId]/invite",
        params: { orgId, roleKey: role.key, origin: "staff" },
      });
    } else {
      router.push({
        pathname: "/(tabs)/admin/[orgId]/staff/invite/[roleKey]",
        params: { orgId, roleKey: role.key, origin: "staff", ...(seasonId ? { seasonId } : {}) },
      });
    }
  };

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: "Invite staff" }} />
      <Heading ref={titleRef} testID="staff-invite-step1-title">
        {INVITE_STEP1.title}
      </Heading>
      {query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      <RadioGroup label={INVITE_STEP1.title}>
        {invitable.map((r) => (
          <RadioOption
            key={r.key}
            testID="staff-invite-role-option"
            label={r.label}
            hint={r.description}
            selected={r.key === chosen}
            onPress={() => setChosen(r.key)}
          />
        ))}
      </RadioGroup>
      <Button
        label={INVITE_STEP1.next}
        testID="staff-invite-next"
        disabled={!role}
        onPress={next}
      />
      <Button
        variant="secondary"
        label={INVITE_STEP1.cancel}
        testID="staff-invite-cancel"
        onPress={() => {
          clearInviteDraft(orgId);
          router.back();
        }}
      />
    </Screen>
  );
}
