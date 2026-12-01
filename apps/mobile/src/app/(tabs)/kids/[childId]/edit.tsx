import type { ChildDetail, UpdateChildRequest } from "@sm/contracts";
import { dobMessage, utcDateOf, validateDateOfBirth } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { api, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useChild } from "@/features/children/useChild";
import { ActionError, LoadError } from "@/features/common/errors";
import { useStringParam } from "@/features/common/params";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { Button, Heading, Screen, TextField } from "@/ui";

type Form = { firstName: string; lastName: string; preferredName: string; dateOfBirth: string };
type Errors = { [K in keyof Form]?: string | undefined };

const initialForm = (c: ChildDetail): Form => ({
  firstName: c.firstName,
  lastName: c.lastName,
  preferredName: c.preferredName ?? "",
  dateOfBirth: c.dateOfBirth,
});

/** Only the fields that differ from what was loaded: a co-guardian's concurrent edit of another field survives. */
function changedFields(child: ChildDetail, form: Form): UpdateChildRequest {
  const patch: UpdateChildRequest = {};
  if (form.firstName.trim() !== child.firstName) patch.firstName = form.firstName.trim();
  if (form.lastName.trim() !== child.lastName) patch.lastName = form.lastName.trim();
  const preferred = form.preferredName.trim() === "" ? null : form.preferredName.trim();
  if (preferred !== (child.preferredName ?? null)) patch.preferredName = preferred;
  if (form.dateOfBirth.trim() !== child.dateOfBirth) patch.dateOfBirth = form.dateOfBirth.trim();
  return patch;
}

/** The date of birth is checked only when it is being changed: a stored one (the child is now 19) must not block other edits. */
function validate(form: Form, patch: UpdateChildRequest): Errors {
  const errors: Errors = {};
  if (form.firstName.trim() === "") errors.firstName = "Enter a first name.";
  if (form.lastName.trim() === "") errors.lastName = "Enter a last name.";
  if (patch.dateOfBirth !== undefined) {
    const dob = validateDateOfBirth(patch.dateOfBirth, utcDateOf(new Date()));
    if (!dob.ok) errors.dateOfBirth = dobMessage(dob.reason);
  }
  return errors;
}

function EditForm({ child }: { child: ChildDetail }) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Form>(() => initialForm(child));
  const [errors, setErrors] = useState<Errors>({});
  const [done, setDone] = useState(false);
  const firstRef = useRef<ComponentRef<typeof TextField>>(null);
  useFocusWhenReady(firstRef, true, { keyboard: true });

  const patch = changedFields(child, form);
  const dirty = Object.keys(patch).length > 0 && !done;
  const { dialog: discard } = useDiscardGuard(dirty);

  // Leave once the "dirty" guard has dropped (state is flushed), so saving never asks to discard.
  useEffect(() => {
    if (done) router.back();
  }, [done, router]);

  const save = useMutation({
    mutationFn: (body: UpdateChildRequest) => api.updateChild(child.id, body),
    onSuccess: (updated) => {
      queryClient.setQueryData(queryKeys.child(child.id), updated);
      void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(child.id) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.children, exact: true });
      setDone(true);
    },
    onError: (error) => {
      if (isApiError(error, "invalid_dob")) {
        const reason = error.fields?.dateOfBirth;
        setErrors({
          dateOfBirth: dobMessage(reason === "future" ? "future" : "too_old"),
        });
      }
    },
  });

  const set = (key: keyof Form) => (text: string) => {
    setForm((f) => ({ ...f, [key]: text }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const submit = () => {
    const found = validate(form, patch);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (Object.keys(patch).length === 0) {
      router.back();
      return;
    }
    save.mutate(patch);
  };

  return (
    <>
      <Heading>Edit details</Heading>
      <TextField
        ref={firstRef}
        testID="edit-child-first-name"
        label="First name"
        value={form.firstName}
        onChangeText={set("firstName")}
        error={errors.firstName}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="next"
      />
      <TextField
        testID="edit-child-last-name"
        label="Last name"
        value={form.lastName}
        onChangeText={set("lastName")}
        error={errors.lastName}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="next"
      />
      <TextField
        testID="edit-child-preferred-name"
        label="Preferred name (optional)"
        value={form.preferredName}
        onChangeText={set("preferredName")}
        error={errors.preferredName}
        autoCapitalize="words"
        autoComplete="off"
        textContentType="none"
        returnKeyType="next"
      />
      <TextField
        testID="edit-child-dob"
        label="Date of birth"
        hint="Year-month-day, like 2016-04-02"
        value={form.dateOfBirth}
        onChangeText={set("dateOfBirth")}
        error={errors.dateOfBirth}
        keyboardType="numbers-and-punctuation"
        autoComplete="off"
        textContentType="none"
        maxLength={10}
        returnKeyType="done"
        onSubmitEditing={submit}
      />
      <ActionError error={save.error} testID="edit-child-error" onRetry={submit} />
      <Button label="Save" testID="edit-child-submit" loading={save.isPending} onPress={submit} />
      {discard}
    </>
  );
}

/** Edit child (FR-011, US2-9): any guardian edits name, preferred name and date of birth. */
export default function EditChild() {
  const childId = useStringParam("childId");
  const child = useChild(childId);
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: "Edit details" }} />
      {child.isError ? (
        <LoadError error={child.error} onRetry={() => void child.refetch()} />
      ) : null}
      {child.data ? <EditForm child={child.data} /> : null}
    </Screen>
  );
}
