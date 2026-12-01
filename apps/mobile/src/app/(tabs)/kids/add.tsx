import {
  type DobIssue,
  dobMessage,
  type Relationship,
  relationshipOptions,
  utcDateOf,
  validateDateOfBirth,
} from "@sm/domain";
import { useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useInitialFocus } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { failureBanner } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { Banner, Button, Heading, RadioGroup, RadioOption, Screen, Text, TextField } from "@/ui";

type Errors = Partial<Record<"firstName" | "lastName" | "dateOfBirth", string>>;

const DOB_FORMAT_MESSAGE = "Enter the date as YYYY-MM-DD, for example 2016-04-02.";
const dobText = (issue: DobIssue): string =>
  issue === "format" ? DOB_FORMAT_MESSAGE : dobMessage(issue);

/**
 * Add a child (US1-5, US1-6, FR-007, FR-010, FR-013, FR-033): first and last name, optional preferred name,
 * date of birth typed as YYYY-MM-DD, and the creator's optional relationship. The creator becomes the child's
 * managing guardian. Focus: first name. Leaving after typing asks to discard.
 */
export default function AddChild() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const firstRef = useRef(null);
  useInitialFocus(firstRef, { keyboard: true });

  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [preferredName, setPreferredName] = useState("");
  const [dob, setDob] = useState("");
  const [relationship, setRelationship] = useState<Relationship | null>(null);
  const [errors, setErrors] = useState<Errors>({});
  const [failure, setFailure] = useState<ReturnType<typeof failureBanner> | null>(null);
  const [busy, setBusy] = useState(false);

  const dirty =
    [firstName, lastName, preferredName, dob].some((v) => v !== "") || relationship !== null;
  const { dialog, markSaved } = useDiscardGuard(dirty);

  const submit = async () => {
    setFailure(null);
    const next: Errors = {};
    if (!firstName.trim()) next.firstName = "Enter their first name.";
    if (!lastName.trim()) next.lastName = "Enter their last name.";
    const check = validateDateOfBirth(dob.trim(), utcDateOf(new Date()));
    if (!check.ok) next.dateOfBirth = dobText(check.reason);
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    setBusy(true);
    try {
      const { child } = await api.createChild({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        preferredName: preferredName.trim() || null,
        dateOfBirth: dob.trim(),
        myRelationship: relationship,
      });
      queryClient.setQueryData(queryKeys.child(child.id), child);
      await queryClient.invalidateQueries({ queryKey: queryKeys.children, exact: true });
      markSaved();
      router.back();
    } catch (error) {
      if (isApiError(error, "invalid_dob")) {
        const issue = error.fields?.dateOfBirth === "future" ? "future" : "too_old";
        setErrors({ dateOfBirth: dobText(issue) });
      } else if (isApiError(error, "validation_failed")) {
        setErrors({
          ...(error.fields?.firstName ? { firstName: "Enter their first name." } : null),
          ...(error.fields?.lastName ? { lastName: "Enter their last name." } : null),
          ...(error.fields?.dateOfBirth ? { dateOfBirth: DOB_FORMAT_MESSAGE } : null),
        });
      } else {
        setFailure(failureBanner(error));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: "Add a child" }} />
      <Heading level="title">Add a child</Heading>
      <Text variant="body" tone="muted">
        You'll be their managing guardian and can invite their other guardians from their profile.
      </Text>
      <TextField
        ref={firstRef}
        testID="add-child-first-name"
        label="First name"
        value={firstName}
        onChangeText={setFirstName}
        error={errors.firstName}
        autoCapitalize="words"
      />
      <TextField
        testID="add-child-last-name"
        label="Last name"
        value={lastName}
        onChangeText={setLastName}
        error={errors.lastName}
        autoCapitalize="words"
      />
      <TextField
        testID="add-child-preferred-name"
        label="Preferred name (optional)"
        value={preferredName}
        onChangeText={setPreferredName}
        autoCapitalize="words"
      />
      <TextField
        testID="add-child-dob"
        label="Date of birth"
        hint="Year, month and day: YYYY-MM-DD. Children must be under 19."
        placeholder="YYYY-MM-DD"
        value={dob}
        onChangeText={setDob}
        error={errors.dateOfBirth}
        keyboardType="numbers-and-punctuation"
        autoCorrect={false}
        maxLength={10}
      />
      <Heading level="heading">Your relationship (optional)</Heading>
      <RadioGroup label="Your relationship (optional)">
        {relationshipOptions().map((option) => (
          <RadioOption
            key={option.value}
            testID={`relationship-${option.value}`}
            label={option.label}
            selected={relationship === option.value}
            onPress={() => setRelationship(relationship === option.value ? null : option.value)}
          />
        ))}
      </RadioGroup>
      {failure ? (
        <Banner
          kind={failure.kind}
          message={failure.message}
          {...(failure.kind === "offline" ? { onRetry: () => void submit() } : null)}
        />
      ) : null}
      <Button label="Save" onPress={() => void submit()} loading={busy} testID="add-child-submit" />
      {dialog}
    </Screen>
  );
}
