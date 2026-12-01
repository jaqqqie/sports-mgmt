import type { CreateInviteRequest } from "@sm/contracts";
import {
  normalizePhone,
  type Relationship,
  relationshipLabel,
  relationshipOptions,
} from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { Share, View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useChild } from "@/features/children/useChild";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { useStringParam } from "@/features/common/params";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { Button, Heading, RadioGroup, RadioOption, Screen, Text, TextField } from "@/ui";

type Kind = "email" | "phone";
type Errors = {
  name?: string | undefined;
  relationship?: string | undefined;
  contact?: string | undefined;
};

/** What the screen knows about one invite: the link only exists right after create or Share again. */
type Active = {
  inviteId: string;
  inviteeName: string;
  relationship: Relationship;
  expiresAt: string;
  url: string | null;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type Choice<V extends string> = { value: V; label: string; testID: string };

const KIND_CHOICES = [
  { value: "email", label: "Email", testID: "invite-contact-email" },
  { value: "phone", label: "Phone number", testID: "invite-contact-phone" },
] as const;
const RELATIONSHIP_CHOICES = relationshipOptions().map((o) => ({
  ...o,
  testID: `relationship-${o.value}`,
}));

const INVITE_ERRORS = {
  not_managing: "Only the managing guardian can invite guardians.",
  guardian_limit: "A child can have up to 8 guardians and pending invites.",
} as const;

/** A pick-one group from a list of choices. */
function ChoiceGroup<V extends string>({
  label,
  choices,
  value,
  onChange,
}: {
  label: string;
  choices: readonly Choice<V>[];
  value: V | null;
  onChange: (next: V) => void;
}) {
  return (
    <RadioGroup label={label}>
      {choices.map((c) => (
        <RadioOption
          key={c.value}
          testID={c.testID}
          label={c.label}
          selected={c.value === value}
          onPress={() => onChange(c.value)}
        />
      ))}
    </RadioGroup>
  );
}

/** Opens the system share sheet. Dismissing it is not an error. */
async function shareMessage(message: string): Promise<void> {
  try {
    await Share.share({ message });
  } catch {
    // the sheet could not open; the in-app Copy link still works
  }
}

/**
 * Invite a guardian (US2-1, FR-015). Two modes by the optional `inviteId` param:
 *  - create: name, relationship, the contact the invite is for; Create opens the share sheet;
 *  - manage (opened from a pending invite in the guardian list): Share again and Revoke.
 * After create or Share again there is an in-app "Copy link" (spec, changed after approval 2026-11-29).
 */
export default function InviteScreen() {
  const childId = useStringParam("childId");
  const manageId = useStringParam("inviteId");
  const router = useRouter();
  const queryClient = useQueryClient();
  const manage = manageId !== "";
  const child = useChild(childId, { enabled: manage });

  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState<Relationship | null>(null);
  const [kind, setKind] = useState<Kind>("email");
  const [contact, setContact] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [created, setCreated] = useState<Active | null>(null);
  const [reshared, setReshared] = useState<{ url: string; expiresAt: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const nameRef = useRef<ComponentRef<typeof TextField>>(null);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);

  const open = manage ? child.data?.openInvites.find((i) => i.inviteId === manageId) : undefined;
  const active: Active | null = created
    ? { ...created, ...(reshared ?? null) }
    : open
      ? {
          inviteId: open.inviteId,
          inviteeName: open.inviteeName,
          relationship: open.relationship,
          expiresAt: reshared?.expiresAt ?? open.expiresAt,
          url: reshared?.url ?? null,
        }
      : null;

  const typed = name !== "" || contact !== "" || relationship !== null;
  const { dialog: discard } = useDiscardGuard(typed && !active && !manage);
  useFocusWhenReady(nameRef, !manage && !created, { keyboard: true });
  useFocusWhenReady(headingRef, active !== null);

  const refreshChild = () =>
    void queryClient.invalidateQueries({ queryKey: queryKeys.child(childId), exact: true });

  const create = useMutation({
    mutationFn: (body: CreateInviteRequest) => api.createInvite(childId, body),
    onSuccess: async (res, body) => {
      setCreated({
        inviteId: res.invite.inviteId,
        inviteeName: body.inviteeName,
        relationship: body.relationship,
        expiresAt: res.invite.expiresAt,
        url: res.inviteUrl,
      });
      setCopied(false);
      refreshChild();
      await shareMessage(res.shareMessage);
    },
  });

  const reshare = useMutation({
    mutationFn: (inviteId: string) => api.reshareInvite(inviteId),
    onSuccess: async (res) => {
      setReshared({ url: res.inviteUrl, expiresAt: res.expiresAt });
      setCopied(false);
      await shareMessage(res.shareMessage);
    },
  });

  const revoke = useMutation({
    mutationFn: (inviteId: string) => api.revokeInvite(inviteId),
    onSuccess: () => {
      refreshChild();
      router.back();
    },
  });

  const submit = () => {
    const found: Errors = {};
    if (name.trim() === "") found.name = "Enter their name.";
    if (relationship === null) found.relationship = "Choose how they are related to the child.";
    const value = contact.trim();
    let body: CreateInviteRequest["contact"] | null = null;
    if (kind === "email") {
      if (EMAIL.test(value)) body = { kind: "email", value };
      else found.contact = "Enter a valid email address.";
    } else {
      const phone = normalizePhone(value);
      if (phone.ok) body = { kind: "phone", value: phone.e164 };
      else found.contact = "Enter a valid phone number.";
    }
    setErrors(found);
    if (relationship === null || body === null || Object.keys(found).length > 0) return;
    create.mutate({ inviteeName: name.trim(), relationship, contact: body });
  };

  const copy = async () => {
    if (!active?.url) return;
    await Clipboard.setStringAsync(active.url);
    setCopied(true);
  };

  if (manage || created) {
    return (
      <Screen scroll>
        <Stack.Screen options={{ title: "Invite a guardian" }} />
        {manage && child.isError ? (
          <LoadError error={child.error} onRetry={() => void child.refetch()} />
        ) : null}
        {active ? (
          <>
            <Heading ref={headingRef} testID="invite-heading">
              {created && !manage ? "Invite ready to share" : `Invite for ${active.inviteeName}`}
            </Heading>
            <Text testID="invite-sent">
              {`${active.inviteeName} (${relationshipLabel(active.relationship).toLowerCase()}) has been invited. The link works until ${formatWhen(active.expiresAt)}.`}
            </Text>
            {active.url === null ? (
              <Text tone="muted">
                The link is only shown when it is made. Use Share again to make a new one; the old
                link then stops working.
              </Text>
            ) : null}
            {active.url !== null ? (
              <Button
                variant="secondary"
                label="Copy link"
                testID="invite-copy-link"
                onPress={() => void copy()}
              />
            ) : null}
            {copied ? (
              <View accessibilityLiveRegion="polite">
                <Text tone="success" testID="invite-copied">
                  Link copied.
                </Text>
              </View>
            ) : null}
            <Button
              label="Share again"
              testID="invite-share-again"
              loading={reshare.isPending}
              onPress={() => reshare.mutate(active.inviteId)}
            />
            <ActionError
              error={reshare.error}
              testID="invite-error"
              byCode={{ invite_invalid: "This invite is no longer pending." }}
              onRetry={() => reshare.mutate(active.inviteId)}
            />
            <Button
              variant="danger"
              label="Revoke invite"
              testID="invite-revoke"
              loading={revoke.isPending}
              onPress={() => revoke.mutate(active.inviteId)}
            />
            <ActionError
              error={revoke.error}
              testID="invite-error"
              byCode={{ invite_invalid: "This invite is no longer pending." }}
              onRetry={() => revoke.mutate(active.inviteId)}
            />
            {created ? (
              <Button
                variant="secondary"
                label="Done"
                testID="invite-done"
                onPress={() => router.back()}
              />
            ) : null}
          </>
        ) : null}
        {manage && child.isSuccess && !open ? (
          <>
            <Heading ref={headingRef} testID="invite-heading">
              This invite is no longer pending
            </Heading>
            <Button label="Back to the child" onPress={() => router.back()} />
          </>
        ) : null}
      </Screen>
    );
  }

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: "Invite a guardian" }} />
      <Heading>Invite a guardian</Heading>
      <Text tone="muted">
        Send the invite link yourself from your own phone. They sign in with their own email, and
        you confirm who accepted.
      </Text>
      <TextField
        ref={nameRef}
        testID="invite-name"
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
      <ChoiceGroup
        label="Relationship to the child"
        choices={RELATIONSHIP_CHOICES}
        value={relationship}
        onChange={(v) => {
          setRelationship(v);
          setErrors((e) => ({ ...e, relationship: undefined }));
        }}
      />
      {errors.relationship ? (
        <AlertText message={errors.relationship} testID="invite-relationship-error" />
      ) : null}
      <ChoiceGroup
        label="The invite is for their"
        choices={KIND_CHOICES}
        value={kind}
        onChange={(v) => {
          setKind(v);
          setErrors((e) => ({ ...e, contact: undefined }));
        }}
      />
      <TextField
        testID="invite-contact"
        label={kind === "email" ? "Their email" : "Their phone number"}
        hint="Only you will see this, when you confirm who accepted."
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
        testID="invite-error"
        byCode={INVITE_ERRORS}
        onRetry={submit}
      />
      <Button
        label="Create invite and share"
        testID="invite-submit"
        loading={create.isPending}
        onPress={submit}
      />
      {discard}
    </Screen>
  );
}
