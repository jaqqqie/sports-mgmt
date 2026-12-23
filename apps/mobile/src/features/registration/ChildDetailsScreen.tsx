import type { ChildDetails, SaveChildDetailsRequest } from "@sm/contracts";
import { CHILD_ITEMS, type ChildItem, isChildItem } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useChild } from "@/features/children/useChild";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { Button, Card, Heading, makeStyles, Placeholder, Screen, Text } from "@/ui";
import {
  changesOf,
  type Edit,
  type Edits,
  editsDiffer,
  formOf,
  hiddenItem,
  type ItemErrors,
  movedSince,
  rebase,
  summaryOf,
  unsent,
} from "./detailsModel";
import { DETAILS, ITEM_LABELS } from "./detailsWording";
import { ItemFields, SeenBy } from "./ItemFields";
import { registrationApi } from "./registrationApi";
import { useChildDetails } from "./useRegistrationQueries";

const useStyles = makeStyles((t) => ({ actions: { gap: t.space.sm } }));

/** The child's details (047, A4): any guardian sees, changes or clears each item. */
export function ChildDetailsScreen({ childId }: { childId: string }) {
  const child = useChild(childId);
  const query = useChildDetails(childId);
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: DETAILS.row }} />
      {query.isError && !query.data ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {query.isPending || child.isPending ? <Placeholder /> : null}
      {query.data && child.data ? (
        <Form
          childId={childId}
          firstName={child.data.firstName}
          details={query.data}
          reload={async () => (await query.refetch()).data}
        />
      ) : null}
    </Screen>
  );
}

function Form({
  childId,
  firstName,
  details,
  reload,
}: {
  childId: string;
  firstName: string;
  details: ChildDetails;
  reload: () => Promise<ChildDetails | undefined>;
}) {
  const styles = useStyles();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [edits, setEdits] = useState<Edits>({});
  const [errors, setErrors] = useState<ItemErrors>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [changed, setChanged] = useState<readonly ChildItem[]>([]);
  const [done, setDone] = useState(false);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);

  const dirty = !done && editsDiffer(details, edits);
  const { dialog } = useDiscardGuard(dirty);
  // Leave once the "dirty" guard has dropped (state is flushed), so saving never asks to discard.
  const focused = useIsFocused();
  useEffect(() => {
    if (done && focused) router.back();
  }, [done, focused, router]);
  const latest = useRef(edits);
  latest.current = edits;

  /** Puts what was typed on top of what is stored now, and marks what someone else changed. */
  const settleOn = (fresh: ChildDetails) => {
    const now = latest.current;
    const moved = movedSince(
      fresh,
      Object.fromEntries(CHILD_ITEMS.flatMap((i) => (now[i] ? [[i, now[i].version]] : []))),
    );
    setEdits(rebase(fresh, now));
    setChanged(moved);
    return moved;
  };

  const save = useMutation({
    mutationFn: ({ items }: { items: SaveChildDetailsRequest["items"]; sent: Edits }) =>
      registrationApi.saveChildDetails(childId, { items }),
    // The values sent are not kept once the screen is gone.
    gcTime: 0,
    onSuccess: (saved, { sent }) => {
      queryClient.setQueryData(queryKeys.childDetails(childId), saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.childActivity(childId) });
      const later = unsent(sent, latest.current, saved);
      setEdits(later);
      setChanged([]);
      // Something typed while it was saving keeps the page open.
      if (!editsDiffer(saved, later)) setDone(true);
    },
    onError: async (error) => {
      if (isApiError(error, "edit_conflict")) {
        const fresh = await reload();
        if (!fresh) return;
        const moved = settleOn(fresh);
        setNotice(DETAILS.detailsChanged(moved.map((i) => ITEM_LABELS[i])));
      } else if (isApiError(error, "address_hidden")) {
        const fresh = await reload();
        if (fresh) settleOn(fresh);
        setNotice(DETAILS.nowHidden);
      } else if (isApiError(error, "validation_failed")) {
        const bad: Partial<Record<ChildItem, Record<string, string>>> = {};
        for (const key of Object.keys(error.fields ?? {}))
          if (isChildItem(key)) bad[key] = { _: DETAILS.checkItem };
        setErrors(bad);
      }
    },
  });

  const submit = () => {
    const found = changesOf(details, edits);
    setErrors(found.errors);
    setNotice(null);
    if (Object.keys(found.errors).length > 0) return;
    if (Object.keys(found.items).length === 0) {
      router.back();
      return;
    }
    save.mutate({ items: found.items, sent: edits });
  };

  const put = (item: ChildItem, edit: Edit | undefined) => {
    setEdits((all) => {
      const next = { ...all };
      if (edit) next[item] = edit;
      else delete next[item];
      return next;
    });
    setErrors((all) => ({ ...all, [item]: undefined }));
  };

  const handled =
    isApiError(save.error, "edit_conflict") || isApiError(save.error, "address_hidden");
  return (
    <>
      <Heading ref={headingRef}>{DETAILS.title(firstName)}</Heading>
      {notice ? (
        <Text tone="danger" accessibilityRole="alert" testID="details-notice">
          {notice}
        </Text>
      ) : null}
      {CHILD_ITEMS.map((item) => {
        const stored = details.items[item];
        const edit = edits[item];
        const version = stored?.version ?? null;
        const shared = details.hiddenFrom.filter(
          (h) => item === "address" || (item === "school" && h.school),
        );
        return (
          <Card key={item} testID={`details-item-${item}`}>
            <Text variant="label">{ITEM_LABELS[item]}</Text>
            {hiddenItem(details, item) ? (
              <Text testID={`details-${item}-hidden`}>
                {DETAILS.hidden(details.hidden?.orgNames ?? [])}
              </Text>
            ) : (
              <View style={styles.actions}>
                {item === "address" ? <SeenBy names={details.seenBy} /> : null}
                {shared.map((h) => (
                  <Text
                    key={`${h.guardianName}-${h.orgName}`}
                    variant="caption"
                    tone="muted"
                    testID={`details-${item}-hidden-from`}
                  >
                    {DETAILS.hiddenFrom(h.guardianName, h.orgName)}
                  </Text>
                ))}
                {changed.includes(item) ? (
                  <Text testID={`details-${item}-saved-now`}>
                    {DETAILS.savedNow(stored ? summaryOf(item, stored.value) : DETAILS.notGiven)}
                  </Text>
                ) : null}
                {edit?.form ? (
                  <ItemFields
                    item={item}
                    form={edit.form}
                    errors={errors[item]}
                    onChange={(form) => put(item, { version: edit.version, form })}
                  />
                ) : edit ? (
                  <Text tone="muted">{DETAILS.willClear}</Text>
                ) : (
                  <Text testID={`details-${item}-summary`} tone={stored ? "default" : "muted"}>
                    {stored ? summaryOf(item, stored.value) : DETAILS.notGiven}
                  </Text>
                )}
                {edit ? (
                  <Button
                    variant="secondary"
                    label={DETAILS.undo}
                    accessibilityLabel={`${DETAILS.undo}, ${ITEM_LABELS[item]}`}
                    testID={`details-${item}-undo`}
                    onPress={() => put(item, undefined)}
                  />
                ) : (
                  <Button
                    variant="secondary"
                    label={stored ? DETAILS.change : DETAILS.add}
                    accessibilityLabel={`${stored ? DETAILS.change : DETAILS.add}, ${ITEM_LABELS[item]}`}
                    testID={`details-${item}-change`}
                    onPress={() =>
                      put(item, { version, form: formOf(item, stored?.value ?? null) })
                    }
                  />
                )}
                {stored && edit?.form !== null ? (
                  <Button
                    variant="secondary"
                    label={DETAILS.clear}
                    accessibilityLabel={`${DETAILS.clear}, ${ITEM_LABELS[item]}`}
                    testID={`details-${item}-clear`}
                    onPress={() => put(item, { version: edit?.version ?? version, form: null })}
                  />
                ) : null}
              </View>
            )}
          </Card>
        );
      })}
      <ActionError
        error={handled ? null : save.error}
        testID="details-save-error"
        onRetry={submit}
      />
      <Button
        label={DETAILS.save}
        testID="details-save"
        disabled={!dirty}
        loading={save.isPending}
        onPress={submit}
      />
      {dialog}
    </>
  );
}
