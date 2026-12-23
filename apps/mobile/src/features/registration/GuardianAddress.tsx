import type { RegistrationDetail } from "@sm/contracts";
import { formatShortDate, utcDateOf } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useRef, useState } from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { describeError } from "@/features/common/errors";
import {
  Button,
  CheckboxRow,
  ConfirmDialog,
  DateField,
  Heading,
  makeStyles,
  Sheet,
  Text,
} from "@/ui";
import { ADMIN_DETAILS } from "./detailsWording";
import { registrationApi } from "./registrationApi";
import { dayOf } from "./wording";

const useStyles = makeStyles((t) => ({ block: { gap: t.space.xs } }));

type Hidden = NonNullable<RegistrationDetail["details"]>["hiddenFrom"][number];

function failureText(error: unknown): string {
  if (isApiError(error, "own_child")) return ADMIN_DETAILS.ownChild;
  if (isApiError(error, "gone")) return ADMIN_DETAILS.gone;
  if (isApiError(error, "validation_failed") && error.fields?.orderDate)
    return ADMIN_DETAILS.badDate;
  return describeError(error).message;
}

/**
 * Under one guardian of a registration (047, A7): that the address is hidden from them, with "Hide address" or, when this
 * club set it, "Stop hiding". `guardianName` is what both dialogs name.
 */
export function GuardianAddress({
  orgId,
  seasonId,
  registration: r,
  guardianId,
  guardianName,
}: {
  orgId: string;
  seasonId: string;
  registration: RegistrationDetail;
  guardianId: string;
  guardianName: string;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const marks = r.details?.hiddenFrom.filter((h) => h.guardianId === guardianId) ?? [];
  const mine = marks.find((h) => h.mine);
  const [hiding, setHiding] = useState(false);
  const [stopping, setStopping] = useState(false);
  const key = queryKeys.registration(orgId, seasonId, r.id);
  // A refusal may mean the page is out of date.
  const refresh = (error: unknown) => {
    if (isApiError(error)) void queryClient.invalidateQueries({ queryKey: key });
  };
  const done = (updated: RegistrationDetail) => queryClient.setQueryData(key, updated);
  const hide = useMutation({
    mutationFn: (body: { orderDate: string; holdsOrder: boolean; school: boolean }) =>
      registrationApi.hideAddress(orgId, seasonId, r.id, guardianId, body),
    onSuccess: (updated) => {
      done(updated);
      setHiding(false);
      announce(ADMIN_DETAILS.hiddenDone(guardianName));
    },
    onError: refresh,
  });
  const show = useMutation({
    mutationFn: () => registrationApi.showAddress(orgId, seasonId, r.id, guardianId),
    onSuccess: (updated) => {
      done(updated);
      setStopping(false);
    },
    onError: (error) => {
      setStopping(false);
      refresh(error);
    },
  });

  return (
    <View style={styles.block}>
      {marks.map((h, i) => (
        // One club may have hidden it on this child and on a brother or sister.
        // biome-ignore lint/suspicious/noArrayIndexKey: a mark has no id
        <Mark key={`${i}-${h.orgName}`} hidden={h} />
      ))}
      {r.can.hideAddress && !mine ? (
        <Button
          variant="secondary"
          label={ADMIN_DETAILS.hide}
          accessibilityLabel={`${ADMIN_DETAILS.hide}, ${guardianName}`}
          testID={`registration-hide-${guardianId}`}
          onPress={() => {
            hide.reset();
            setHiding(true);
          }}
        />
      ) : null}
      {r.can.hideAddress && mine ? (
        <Button
          variant="secondary"
          label={ADMIN_DETAILS.stop}
          accessibilityLabel={`${ADMIN_DETAILS.stop}, ${guardianName}`}
          testID={`registration-show-${guardianId}`}
          onPress={() => setStopping(true)}
        />
      ) : null}
      {show.error ? (
        <Text tone="danger" accessibilityRole="alert" testID="registration-show-error">
          {failureText(show.error)}
        </Text>
      ) : null}
      {hiding ? (
        <HideSheet
          guardianName={guardianName}
          saving={hide.isPending}
          error={hide.error}
          onClose={() => setHiding(false)}
          onSave={(body) => hide.mutate(body)}
        />
      ) : null}
      <ConfirmDialog
        visible={stopping}
        testIDPrefix="registration-show"
        title={ADMIN_DETAILS.stopTitle(guardianName)}
        message={marks.length > 1 ? ADMIN_DETAILS.stopStillHidden : ADMIN_DETAILS.stopMessage}
        confirmLabel={ADMIN_DETAILS.stop}
        cancelLabel="Cancel"
        confirmDisabled={show.isPending}
        onConfirm={() => show.mutate()}
        onCancel={() => setStopping(false)}
      />
    </View>
  );
}

function Mark({ hidden }: { hidden: Hidden }) {
  return (
    <>
      <Text variant="label" testID="registration-address-hidden">
        {ADMIN_DETAILS.marked(hidden.orgName, hidden.school)}
      </Text>
      {hidden.mine && hidden.orderDate && hidden.setAt ? (
        <Text variant="caption" tone="muted">
          {ADMIN_DETAILS.setBy(
            formatShortDate(hidden.orderDate),
            dayOf(hidden.setAt),
            hidden.setByName,
          )}
        </Text>
      ) : null}
    </>
  );
}

function HideSheet({
  guardianName,
  saving,
  error,
  onClose,
  onSave,
}: {
  guardianName: string;
  saving: boolean;
  error: unknown;
  onClose: () => void;
  onSave: (body: { orderDate: string; holdsOrder: boolean; school: boolean }) => void;
}) {
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useInitialFocus(titleRef);
  const [orderDate, setOrderDate] = useState<string | null>(null);
  const [holdsOrder, setHoldsOrder] = useState(false);
  const [school, setSchool] = useState(false);
  return (
    <Sheet testID="registration-hide-sheet" onClose={onClose}>
      <Heading ref={titleRef} level="heading">
        {ADMIN_DETAILS.hideTitle(guardianName)}
      </Heading>
      <DateField
        testID="registration-hide-date"
        label={ADMIN_DETAILS.orderDate}
        value={orderDate}
        initialValue={utcDateOf(new Date())}
        onChange={setOrderDate}
      />
      <CheckboxRow
        label={ADMIN_DETAILS.holdsOrder}
        testID="registration-hide-holds"
        checked={holdsOrder}
        onChange={setHoldsOrder}
      />
      <CheckboxRow
        label={ADMIN_DETAILS.hideSchool}
        testID="registration-hide-school"
        checked={school}
        onChange={setSchool}
      />
      {error ? (
        <Text tone="danger" accessibilityRole="alert" testID="registration-hide-error">
          {failureText(error)}
        </Text>
      ) : null}
      <Button
        label={ADMIN_DETAILS.hideSave}
        testID="registration-hide-save"
        disabled={orderDate === null || !holdsOrder}
        loading={saving}
        onPress={() => {
          if (orderDate !== null) onSave({ orderDate, holdsOrder, school });
        }}
      />
    </Sheet>
  );
}
