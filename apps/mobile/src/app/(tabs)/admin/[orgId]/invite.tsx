import type { AdminInviteCreateRequest } from "@sm/contracts";
import { normalizePhone } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { Share, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { queryKeys } from "@/api/keys";
import { adminApi } from "@/features/admin/adminApi";
import { useAdminFailure } from "@/features/admin/useAdminQueries";
import { ActionError } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { useStringParam } from "@/features/common/params";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { Button, Heading, RadioGroup, RadioOption, Screen, Text, TextField } from "@/ui";

type Kind = "email" | "phone";
type Errors = { name?: string | undefined; contact?: string | undefined };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const KIND_CHOICES = [
  { value: "email", label: "Email", testID: "admin-invite-kind-email" },
  { value: "phone", label: "Phone number", testID: "admin-invite-kind-phone" },
] as const;

const INVITE_ERRORS = {
  admin_limit: "An organization can have up to 10 admins and pending invites.",
} as const;

/** Opens the system share sheet. Dismissing it is not an error. */
async function shareMessage(message: string): Promise<void> {
  try {
    await Share.share({ message });
  } catch {
    // the sheet could not open; the in-app Copy link still works
  }
}

/**
 * Invite a co-admin (US2-1, FR-017): their name and the email or phone number the invite is meant for (shown only
 * to the admin who confirms who accepted). Create opens the share sheet with the link; the in-app "Copy link"
 * stays beside it (the share sheet cannot be driven by the e2e flows, as in 001). Back asks to discard when typed.
 */
export default function InviteCoAdmin() {
  const orgId = useStringParam("orgId");
  const router = useRouter();
  const queryClient = useQueryClient();
  const onFailure = useAdminFailure(orgId);
  const [name, setName] = useState("");
  const [kind, setKind] = useState<Kind>("email");
  const [contact, setContact] = useState("");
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
  const { dialog: discard } = useDiscardGuard(typed && !created);
  useFocusWhenReady(nameRef, !created, { keyboard: true });
  useFocusWhenReady(headingRef, created !== null);

  const create = useMutation({
    mutationFn: (body: AdminInviteCreateRequest) => adminApi.createInvite(orgId, body),
    onSuccess: async (res, body) => {
      setCreated({
        inviteeName: body.inviteeName,
        url: res.inviteUrl,
        expiresAt: res.invite.expiresAt,
      });
      setCopied(false);
      void queryClient.invalidateQueries({ queryKey: queryKeys.org(orgId), exact: true });
      await shareMessage(res.shareMessage);
    },
    onError: onFailure,
  });

  const submit = () => {
    const found: Errors = {};
    if (name.trim() === "") found.name = "Enter their name.";
    const value = contact.trim();
    let body: AdminInviteCreateRequest["contact"] | null = null;
    if (kind === "email") {
      if (EMAIL.test(value)) body = { kind: "email", value };
      else found.contact = "Enter a valid email address.";
    } else {
      const phone = normalizePhone(value);
      if (phone.ok) body = { kind: "phone", value: phone.e164 };
      else found.contact = "Enter a valid phone number.";
    }
    setErrors(found);
    if (body === null || Object.keys(found).length > 0) return;
    create.mutate({ inviteeName: name.trim(), contact: body });
  };

  const copy = async () => {
    if (!created) return;
    await Clipboard.setStringAsync(created.url);
    setCopied(true);
  };

  if (created) {
    return (
      <Screen scroll>
        <Stack.Screen options={{ title: "Invite a co-admin" }} />
        <Heading ref={headingRef} testID="admin-invite-heading">
          Invite ready to share
        </Heading>
        <Text testID="admin-invite-sent">
          {`${created.inviteeName} has been invited. The link works until ${formatWhen(created.expiresAt)}. They’ll set up a second sign-in step after an admin confirms who they are.`}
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
        <Button label="Done" testID="admin-invite-done" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: "Invite a co-admin" }} />
      <Heading>Invite a co-admin</Heading>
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
        {KIND_CHOICES.map((c) => (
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
      {discard}
    </Screen>
  );
}
