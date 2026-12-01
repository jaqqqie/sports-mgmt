import type { UpdateMeRequest } from "@sm/contracts";
import { normalizePhone } from "@sm/domain";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { api } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { failureBanner } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { formatPhoneForInput } from "@/forms/phone";
import { Banner, Button, Heading, Screen, Text, TextField } from "@/ui";

type Edits = { firstName?: string; lastName?: string; phone?: string };
type Errors = Partial<Record<"firstName" | "lastName" | "phone", string>>;

/**
 * Edit my profile (FR-012): name and phone. The sign-in email cannot be changed in this slice. Only the
 * fields that changed are sent. Focus: first name. Leaving after typing asks to discard; Back returns to Account.
 */
export default function EditProfile() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const firstRef = useRef(null);
  useInitialFocus(firstRef, { keyboard: true });

  const me = useQuery({ queryKey: queryKeys.me, queryFn: api.me });
  const profile = me.data?.profile ?? null;
  const [edits, setEdits] = useState<Edits>({});
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<ReturnType<typeof failureBanner> | null>(null);
  const [busy, setBusy] = useState(false);

  const stored = {
    firstName: profile?.firstName ?? "",
    lastName: profile?.lastName ?? "",
    phone: profile ? formatPhoneForInput(profile.phone) : "",
  };
  const value = {
    firstName: edits.firstName ?? stored.firstName,
    lastName: edits.lastName ?? stored.lastName,
    phone: edits.phone ?? stored.phone,
  };
  const dirty = (Object.keys(edits) as Array<keyof Edits>).some((k) => edits[k] !== stored[k]);
  const { dialog, markSaved } = useDiscardGuard(dirty);
  const set = (key: keyof Edits) => (text: string) => setEdits((e) => ({ ...e, [key]: text }));

  const submit = async () => {
    if (!profile) return;
    setFailure(null);
    const next: Errors = {};
    const body: UpdateMeRequest = {};
    if (!value.firstName.trim()) next.firstName = "Enter your first name.";
    else if (value.firstName.trim() !== profile.firstName) body.firstName = value.firstName.trim();
    if (!value.lastName.trim()) next.lastName = "Enter your last name.";
    else if (value.lastName.trim() !== profile.lastName) body.lastName = value.lastName.trim();
    const phone = normalizePhone(value.phone);
    if (!phone.ok) next.phone = "Enter a valid phone number, like (415) 555-2671.";
    else if (phone.e164 !== profile.phone) body.phone = phone.e164;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    if (Object.keys(body).length === 0) {
      router.back();
      return;
    }
    setBusy(true);
    try {
      const { profile: updated } = await api.updateMe(body);
      queryClient.setQueryData(queryKeys.me, (old: typeof me.data) =>
        old ? { ...old, profile: updated } : old,
      );
      markSaved();
      router.back();
    } catch (error) {
      setFailure(failureBanner(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: "Edit my profile" }} />
      <Heading level="title">Edit my profile</Heading>
      <Text variant="body" tone="muted">
        Your name is shown to the other guardians of your children. Your sign-in email can't be
        changed here.
      </Text>
      <TextField
        ref={firstRef}
        testID="edit-profile-first-name"
        label="First name"
        value={value.firstName}
        onChangeText={set("firstName")}
        error={errors.firstName}
        autoCapitalize="words"
      />
      <TextField
        testID="edit-profile-last-name"
        label="Last name"
        value={value.lastName}
        onChangeText={set("lastName")}
        error={errors.lastName}
        autoCapitalize="words"
      />
      <TextField
        testID="edit-profile-phone"
        label="Phone number"
        value={value.phone}
        onChangeText={set("phone")}
        error={errors.phone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      {failure ? (
        <Banner
          kind={failure.kind}
          message={failure.message}
          {...(failure.kind === "offline" ? { onRetry: () => void submit() } : null)}
        />
      ) : null}
      <Button
        label="Save"
        onPress={() => void submit()}
        loading={busy}
        disabled={!profile}
        testID="edit-profile-submit"
      />
      {dialog}
    </Screen>
  );
}
