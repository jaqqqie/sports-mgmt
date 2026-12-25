import { AcceptTermsRequest, AGE_ATTESTATION_VERSION } from "@sm/contracts";
import { normalizePhone } from "@sm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { api, isApiError, isNetworkError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { loadPendingInviteEntry } from "@/auth/pendingInvite";
import { signOut, useSession } from "@/auth/session";
import { accountDraftFor, clearAccountDraft } from "@/onboarding/accountDraft";
import { anchored, nextOnboardingRoute } from "@/onboarding/next";
import { endStartIntent, setStartIntent, startIntent } from "@/onboarding/startIntent";
import { clearTermsAccepted, termsAcceptedFor } from "@/onboarding/termsAccepted";
import { useNoBack } from "@/onboarding/useNoBack";
import { Banner, Button, Heading, RadioGroup, RadioOption, Screen, Text, TextField } from "@/ui";

type Age = "adult" | "minor" | null;
type Errors = Partial<Record<"firstName" | "lastName" | "phone" | "age", string>>;

/**
 * Profile setup (FR-006, US1-1, US1-7): name, phone and the 18+ confirmation. No Back: finish or sign out.
 * "I am under 18" creates no profile: `POST /v1/me/age-declined` deletes the sign-in account, the phone signs
 * out, and the under-18 screen ends the path (a typed name and phone are not needed for it).
 */
export default function Profile() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const firstRef = useRef(null);
  useInitialFocus(firstRef, { keyboard: true });
  const { allowLeaving } = useNoBack();

  // 055: what was typed on create account, only when it was typed for the address that is signed in now (a link can sign
  // in someone else). Still editable; saved only by this screen.
  const session = useSession();
  const email = session.status === "signedIn" ? (session.session.user.email ?? null) : null;
  const [draft] = useState(() => accountDraftFor(email));
  const [firstName, setFirstName] = useState(draft?.firstName ?? "");
  const [lastName, setLastName] = useState(draft?.lastName ?? "");
  const [phone, setPhone] = useState(draft?.phone ?? "");
  // The session can be known a moment after this screen opens: fill in then, without overwriting anything typed.
  const filled = useRef(draft !== null);
  useEffect(() => {
    if (filled.current || !email) return;
    filled.current = true;
    const late = accountDraftFor(email);
    if (!late) return;
    setFirstName((now) => now || late.firstName);
    setLastName((now) => now || late.lastName);
    setPhone((now) => now || late.phone);
  }, [email]);
  const [age, setAge] = useState<Age>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<{ kind: "offline" | "error"; message: string } | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  /** 058: this screen already made the profile on an earlier try. */
  const madeHere = useRef(false);

  const handleFailure = (error: unknown) => {
    setFailure(
      isNetworkError(error)
        ? { kind: "offline", message: "You're offline. Check your connection." }
        : { kind: "error", message: "We couldn't finish that. Try again." },
    );
  };

  const declineAge = async () => {
    try {
      await api.ageDeclined();
    } catch (error) {
      handleFailure(error);
      return;
    }
    await signOut("local");
    queryClient.clear();
    allowLeaving();
    router.replace("/(auth)/under-18");
  };

  const createProfile = async () => {
    const next: Errors = {};
    if (!firstName.trim()) next.firstName = "Enter your first name.";
    if (!lastName.trim()) next.lastName = "Enter your last name.";
    const parsed = normalizePhone(phone);
    if (!parsed.ok) next.phone = "Enter a valid phone number, like (415) 555-2671.";
    setErrors(next);
    if (next.firstName || next.lastName || !parsed.ok) return;
    // 051: only a new person is asked what brings them here, and not one who came by a link. Kept before sending, so a lost
    // answer or a closed app doesn't lose the question.
    const askedBefore = (await startIntent()) === "ask";
    if (!askedBefore && !(await loadPendingInviteEntry())) await setStartIntent("ask");
    try {
      const fields = { firstName: firstName.trim(), lastName: lastName.trim(), phone: parsed.e164 };
      // 058: a retry after the terms could not be saved. The profile was made by the first try, so anything
      // corrected since is sent as a change.
      const { profile } = madeHere.current
        ? await api.updateMe(fields)
        : await api.createProfile({
            ...fields,
            isAdult: true,
            ageAttestationVersion: AGE_ATTESTATION_VERSION,
          });
      madeHere.current = true;
      queryClient.setQueryData(queryKeys.me, (old: unknown) =>
        old && typeof old === "object" ? { ...old, profile } : old,
      );
    } catch (error) {
      // A profile that already exists is fine: carry on as if it was just made.
      if (!isApiError(error, "profile_exists")) {
        handleFailure(error);
        return;
      }
      // Made somewhere else, not by an earlier try from here: not a new person.
      if (!askedBefore) await endStartIntent();
    }
    // 058: the tick on create account. Profile setup doesn't move on until it is saved; a retry finds the profile made.
    const terms = AcceptTermsRequest.safeParse({ version: termsAcceptedFor(email) });
    if (terms.success) {
      try {
        await api.acceptTerms(terms.data);
      } catch (error) {
        // A refusal that a retry cannot change (an API without this route or this version) must not trap a new
        // person here: move on without a row, like anyone else who has none (release blocker 59).
        const permanent = isApiError(error) && [400, 404, 422].includes(error.status);
        if (!permanent) {
          handleFailure(error);
          return;
        }
      }
    }
    clearTermsAccepted();
    clearAccountDraft();
    void queryClient.invalidateQueries({ queryKey: queryKeys.me });
    const next2 = await nextOnboardingRoute();
    allowLeaving();
    // 057: with the alerts switch off this can be where first sign-in ends, which may be a page inside a tab.
    router.replace(next2, anchored(next2) ? { withAnchor: true } : undefined);
  };

  const submit = async () => {
    setFailure(null);
    if (age === null) {
      setErrors({ age: "Choose one: confirm you're 18 or older, or say you're under 18." });
      return;
    }
    setBusy(true);
    try {
      if (age === "minor") await declineAge();
      else await createProfile();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll keyboardPersistTaps headerless>
      <Heading level="display">About you</Heading>
      <Text variant="body" tone="muted">
        Your name is shown to the other guardians of your children. Your phone number stays private
        for now.
      </Text>
      <TextField
        ref={firstRef}
        testID="profile-first-name"
        label="First name"
        value={firstName}
        onChangeText={setFirstName}
        error={errors.firstName}
        autoComplete="given-name"
        textContentType="givenName"
        autoCapitalize="words"
      />
      <TextField
        testID="profile-last-name"
        label="Last name"
        value={lastName}
        onChangeText={setLastName}
        error={errors.lastName}
        autoComplete="family-name"
        textContentType="familyName"
        autoCapitalize="words"
      />
      <TextField
        testID="profile-phone"
        label="Phone number"
        value={phone}
        onChangeText={setPhone}
        error={errors.phone}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
      />
      <Heading level="heading">Are you 18 or older?</Heading>
      <RadioGroup label="Are you 18 or older?">
        <RadioOption
          testID="profile-age-adult"
          label="I confirm I am 18 or older"
          selected={age === "adult"}
          onPress={() => setAge("adult")}
        />
        <RadioOption
          testID="profile-age-minor"
          label="I am under 18"
          selected={age === "minor"}
          onPress={() => setAge("minor")}
        />
      </RadioGroup>
      {errors.age ? (
        <Text
          testID="profile-age-error"
          variant="caption"
          tone="danger"
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
        >
          {errors.age}
        </Text>
      ) : null}
      {failure ? (
        failure.kind === "offline" ? (
          <Banner kind="offline" message={failure.message} onRetry={() => void submit()} />
        ) : (
          <Text
            testID="profile-error"
            variant="body"
            tone="danger"
            accessibilityRole="alert"
            accessibilityLiveRegion="polite"
          >
            {failure.message}
          </Text>
        )
      ) : null}
      <Button
        label="Continue"
        onPress={() => void submit()}
        loading={busy}
        testID="profile-submit"
      />
      <Button
        label="Sign out"
        variant="secondary"
        onPress={() => void signOut("local")}
        testID="profile-sign-out"
      />
    </Screen>
  );
}
