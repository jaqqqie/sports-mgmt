import { useMutation, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { randomUUID } from "expo-crypto";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useLeague } from "@/features/admin/useLeagueQueries";
import { ActionError, AlertText, LoadError } from "@/features/common/errors";
import { formatWhen } from "@/features/common/format";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { parseContact } from "@/features/staff/inviteContact";
import { shareInviteMessage } from "@/features/staff/shareInvite";
import { INVITE_STEP2, ORG_INVITE } from "@/features/staff/wording";
import { Button, Heading, Placeholder, Screen, Text, TextField } from "@/ui";
import { startApi } from "./startApi";
import { CLUBS } from "./wording";

type Errors = { name?: string | undefined; email?: string | undefined };

/** 051 A4: the invite for who runs a club, made by its league's admin, who shares the link. Done goes back to where it was opened. */
export function ClubInviteScreen({ leagueId, orgId }: { leagueId: string; orgId: string }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const league = useLeague(leagueId);
  const member = league.data?.members.find((m) => m.id === orgId);
  // The same id for a retry; a replay has no link, so a new one is made then.
  const inviteId = useRef<string | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const name = typed ?? member?.admin?.inviteeName ?? "";
  const [email, setEmail] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const [created, setCreated] = useState<{ name: string; url: string; expiresAt: string } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const headingRef = useRef<ComponentRef<typeof Heading>>(null);
  const readyRef = useRef<ComponentRef<typeof Heading>>(null);
  useFocusWhenReady(headingRef, created === null && league.isSuccess);
  useFocusWhenReady(readyRef, created !== null);
  const sending = useRef(false);
  const { dialog } = useDiscardGuard(!created && (typed !== null || email !== ""), {
    discardOnTabTap: true,
  });

  const send = useMutation({
    mutationFn: async (body: { name: string; email: string }) => {
      const invite = () => {
        inviteId.current ??= randomUUID();
        return startApi.inviteClub(leagueId, orgId, { id: inviteId.current, ...body });
      };
      let res = await invite();
      if (res.replayed) {
        // The first answer was lost, and the link with it: a new invite closes that one.
        inviteId.current = null;
        res = await invite();
      }
      inviteId.current = null;
      if (res.inviteUrl === null || res.shareMessage === null) throw new Error("no link");
      return { url: res.inviteUrl, message: res.shareMessage, expiresAt: res.invite.expiresAt };
    },
    onSuccess: async (res, body) => {
      setCreated({ name: body.name, url: res.url, expiresAt: res.expiresAt });
      void queryClient.invalidateQueries({ queryKey: queryKeys.league(leagueId), exact: true });
      await shareInviteMessage(res.message);
    },
    onError: (error) => {
      if (isApiError(error) && error.status === 404)
        void queryClient.invalidateQueries({ queryKey: queryKeys.league(leagueId), exact: true });
    },
    onSettled: () => {
      sending.current = false;
    },
  });

  const submit = () => {
    const parsed = parseContact(email);
    const found: Errors = {
      name: name.trim() ? undefined : CLUBS.theirNameMissing,
      email: parsed.ok ? undefined : parsed.message,
    };
    setErrors(found);
    if (!parsed.ok || found.name || sending.current) return;
    sending.current = true;
    send.mutate({ name: name.trim(), email: parsed.contact.value });
  };

  if (created) {
    return (
      <Screen scroll>
        <Stack.Screen options={{ title: "" }} />
        <Heading ref={readyRef} testID="club-invite-ready">
          {CLUBS.ready}
        </Heading>
        <Text>{ORG_INVITE.sent(created.name, formatWhen(created.expiresAt))}</Text>
        <Button
          variant="secondary"
          label={CLUBS.copy}
          testID="club-invite-copy"
          onPress={() => {
            void Clipboard.setStringAsync(created.url).then(() => setCopied(true));
          }}
        />
        {copied ? (
          <View accessibilityLiveRegion="polite">
            <Text tone="success">{CLUBS.copied}</Text>
          </View>
        ) : null}
        <Button label={CLUBS.done} testID="club-invite-done" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: CLUBS.inviteTitle }} />
      {league.isError ? (
        <LoadError error={league.error} onRetry={() => void league.refetch()} />
      ) : null}
      {league.isPending ? <Placeholder /> : null}
      {member ? (
        <Heading ref={headingRef} testID="club-invite-heading">
          {CLUBS.inviteFor(member.name)}
        </Heading>
      ) : null}
      <TextField
        testID="club-invite-name"
        label={CLUBS.theirName}
        value={name}
        onChangeText={(t) => {
          setTyped(t);
          setErrors((e) => ({ ...e, name: undefined }));
        }}
        error={errors.name}
        maxLength={100}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
      />
      <TextField
        testID="club-invite-email"
        label={INVITE_STEP2.contactLabel}
        hint={INVITE_STEP2.contactHint}
        value={email}
        onChangeText={(t) => {
          setEmail(t);
          setErrors((e) => ({ ...e, email: undefined }));
        }}
        error={errors.email}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      {isApiError(send.error) && send.error.status === 404 ? (
        <AlertText message={CLUBS.cantInvite} testID="club-invite-error" />
      ) : (
        <ActionError error={send.error} testID="club-invite-error" onRetry={submit} />
      )}
      <Button
        label={CLUBS.send}
        testID="club-invite-send"
        loading={send.isPending}
        onPress={submit}
      />
      {dialog}
    </Screen>
  );
}
