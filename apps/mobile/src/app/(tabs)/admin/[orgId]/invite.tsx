import type { AdminInviteCreateRequest } from "@sm/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { ActionError } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { useStringParam } from "@/features/common/params";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import {
  CONTACT_KIND_CHOICES,
  type ContactKind,
  parseContact,
} from "@/features/staff/inviteContact";
import { clearInviteDraft, getInviteDraft, saveInviteDraft } from "@/features/staff/inviteDraft";
import { shareInviteMessage } from "@/features/staff/shareInvite";
import { useRoles } from "@/features/staff/useRoles";
import { INVITE_STEP2, ORG_INVITE } from "@/features/staff/wording";
import { Button, Heading, RadioGroup, RadioOption, Screen, Text, TextField } from "@/ui";

type Errors = { name?: string | undefined; contact?: string | undefined };

const INVITE_ERRORS = {
  admin_limit: "An organization can have up to 10 admins and pending invites.",
} as const;

/**
 * Invite a co-admin (US2-1, FR-017): their name and the email or phone number the invite is meant for (shown only
 * to the admin who confirms who accepted). Create opens the share sheet with the link; the in-app "Copy link"
 * stays beside it (the share sheet cannot be driven by the e2e flows, as in 001). Back asks to discard when typed.
 * 006: the words come from the role's definition (`label`, `isAdmin`, `needsMfa`): an admin role reads exactly as in 002;
 * another org-scoped role is "Invite a <label>" and doesn't promise a second step it doesn't need. From Invite staff,
 * step 1 (`origin=staff`) Back keeps what was typed and Cancel asks; Done then returns to the Staff page.
 */
export default function InviteCoAdmin() {
  const orgId = useStringParam("orgId");
  const roleKey = useStringParam("roleKey"); // from step 1; absent from the backup card, which means the admin role
  const fromStep1 = useStringParam("origin") === "staff";
  const { roleOf } = useRoles();
  const roleDef = roleKey ? roleOf(roleKey) : undefined;
  const role = roleDef
    ? { label: roleDef.label, isAdmin: roleDef.isAdmin, needsMfa: roleDef.needsMfa }
    : null;
  const [draft] = useState(() => {
    const d = fromStep1 ? getInviteDraft(orgId) : undefined;
    return d?.roleKey === roleKey ? d : undefined;
  });
  const [inviteId] = useState(() => draft?.inviteId ?? randomUUID()); // the same for every retry of this form (FR-022)
  const router = useRouter();
  const queryClient = useQueryClient();
  const onFailure = useAdminFailure(orgId);
  const [name, setName] = useState(draft?.name ?? "");
  const [kind, setKind] = useState<ContactKind>(draft?.kind ?? "email");
  const [contact, setContact] = useState(draft?.contact ?? "");
  const [errors, setErrors] = useState<Errors>({});
  const [created, setCreated] = useState<{
    inviteeName: string;
    url: string;
    expiresAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);

  const typed = name !== "" || contact !== "";
  // With step 1 under this screen Back keeps the draft and asks nothing; Cancel asks when something was typed.
  const {
    dialog: discard,
    ask,
    markSaved,
  } = useDiscardGuard(!fromStep1 && typed && !created, { discardOnTabTap: true });
  useEffect(() => {
    if (fromStep1 && !created) {
      saveInviteDraft(orgId, {
        roleKey,
        inviteId,
        name,
        kind,
        contact,
        seasonId: "",
        teamId: "",
        position: null,
      });
    }
  }, [fromStep1, created, orgId, roleKey, inviteId, name, kind, contact]);
  const exitToStaff = () => {
    clearInviteDraft(orgId);
    markSaved();
    router.dismissTo({ pathname: "/(tabs)/admin/[orgId]/staff", params: { orgId } });
  };
  useFocusWhenReady(nameRef, !created, { keyboard: true });
  useFocusWhenReady(headingRef, created !== null);

  const create = useMutation({
    mutationFn: async (body: AdminInviteCreateRequest) => {
      const res = await adminApi.createInvite(orgId, body);
      // A replay (the first answer was lost) carries no link: ask for a fresh one (SI-10).
      if (!res.replayed && res.inviteUrl !== null && res.shareMessage !== null) {
        return { url: res.inviteUrl, message: res.shareMessage, expiresAt: res.invite.expiresAt };
      }
      const fresh = await adminApi.reshareInvite(res.invite.inviteId);
      return { url: fresh.inviteUrl, message: fresh.shareMessage, expiresAt: fresh.expiresAt };
    },
    onSuccess: async (res, body) => {
      if (fromStep1) clearInviteDraft(orgId);
      setCreated({ inviteeName: body.inviteeName, url: res.url, expiresAt: res.expiresAt });
      setCopied(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
      await shareInviteMessage(res.message);
    },
    onError: onFailure,
  });

  const submit = () => {
    const found: Errors = {};
    if (name.trim() === "") found.name = "Enter their name.";
    const parsed = parseContact(kind, contact);
    if (!parsed.ok) found.contact = parsed.message;
    setErrors(found);
    if (!parsed.ok || Object.keys(found).length > 0) return;
    create.mutate({
      id: inviteId,
      inviteeName: name.trim(),
      contact: parsed.contact,
      ...(roleKey ? { roleKey } : {}),
    });
  };

  const copy = async () => {
    if (!created) return;
    await Clipboard.setStringAsync(created.url);
    setCopied(true);
  };

  if (created) {
    return (
      <Screen scroll>
        <Stack.Screen options={{ title: ORG_INVITE.title(role) }} />
        <Heading ref={headingRef} testID="admin-invite-heading">
          Invite ready to share
        </Heading>
        <Text testID="admin-invite-sent">
          {ORG_INVITE.sent(created.inviteeName, formatWhen(created.expiresAt), role)}
        </Text>
        <Button
          variant="secondary"
          label="Copy link"
          testID="admin-invite-copy-link"
          onPress={() => void copy()}
        />
        {copied ? (
          <View accessibilityLiveRegion="polite">
            <Text tone="success" testID="admin-invite-copied">
              Link copied.
            </Text>
          </View>
        ) : null}
        <Button
          label="Done"
          testID="admin-invite-done"
          onPress={() => (fromStep1 ? exitToStaff() : router.back())}
        />
      </Screen>
    );
  }

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: ORG_INVITE.title(role) }} />
      <Heading>{ORG_INVITE.title(role)}</Heading>
      <Text tone="muted">
        Send the invite link yourself from your own phone. They sign in with their own email, and an
        admin confirms who accepted.
      </Text>
      <TextField
        ref={nameRef}
        testID="admin-invite-name"
        label="Their name"
        value={name}
        onChangeText={(t) => {
          setName(t);
          setErrors((e) => ({ ...e, name: undefined }));
        }}
        error={errors.name}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="next"
      />
      <RadioGroup label="The invite is for their">
        {CONTACT_KIND_CHOICES.map((c) => (
          <RadioOption
            key={c.value}
            testID={c.testID}
            label={c.label}
            selected={c.value === kind}
            onPress={() => {
              setKind(c.value);
              setErrors((e) => ({ ...e, contact: undefined }));
            }}
          />
        ))}
      </RadioGroup>
      <TextField
        testID="admin-invite-contact"
        label={kind === "email" ? "Their email" : "Their phone number"}
        hint="Only admins will see this, when they confirm who accepted."
        value={contact}
        onChangeText={(t) => {
          setContact(t);
          setErrors((e) => ({ ...e, contact: undefined }));
        }}
        error={errors.contact}
        keyboardType={kind === "email" ? "email-address" : "phone-pad"}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        textContentType="none"
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <ActionError
        error={create.error}
        testID="admin-invite-error"
        byCode={INVITE_ERRORS}
        onRetry={submit}
      />
      <Button
        label="Create invite and share"
        testID="admin-invite-submit"
        loading={create.isPending}
        onPress={submit}
      />
      {fromStep1 ? (
        <Button
          variant="secondary"
          label={INVITE_STEP2.cancel}
          testID="admin-invite-cancel"
          onPress={() => (typed ? ask(exitToStaff) : exitToStaff())}
        />
      ) : null}
      {discard}
    </Screen>
  );
}
