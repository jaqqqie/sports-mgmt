import type { EditConflict, SeasonDetail, WaitlistSetting } from "@sm/contracts";
import { OFFER_DAYS_MAX, OFFER_DAYS_MIN } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useSeason, useSeasonCache, useSeasonFailure } from "@/features/seasons/useSeasonQueries";
import { Button, Card, Heading, Placeholder, Screen, Stepper, SwitchRow, Text } from "@/ui";
import { waitlistApi } from "./waitlistApi";
import { SETTINGS } from "./wording";

type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;

/** A season's three waitlist switches (050, A5b, A8). An archived season is read only. Conflicts as on the Questions page. */
export function WaitlistSettings({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const season = useSeason(orgId, seasonId);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);
  const setting = season.data?.waitlist;

  return (
    <Screen scroll>
      <Stack.Screen options={{ title: SETTINGS.title }} />
      <Heading ref={headingRef}>{SETTINGS.title}</Heading>
      {season.isError && !season.data ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {season.isPending ? <Placeholder /> : null}
      {conflict ? <ConflictBanner testID="waitlist-conflict" conflict={conflict} /> : null}
      {season.data && setting ? (
        // A newer version starts the switches again from what is saved.
        <Form
          key={setting.version}
          orgId={orgId}
          season={season.data}
          setting={setting}
          onSubmit={() => setConflict(null)}
          onConflict={(c) => {
            setConflict(c);
            void season.refetch();
          }}
        />
      ) : null}
    </Screen>
  );
}

function Form({
  orgId,
  season,
  setting,
  onSubmit,
  onConflict,
}: {
  orgId: string;
  season: SeasonDetail;
  setting: WaitlistSetting;
  onSubmit: () => void;
  onConflict: (conflict: Conflict) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const cache = useSeasonCache(orgId);
  const onFailure = useSeasonFailure(orgId, season.id);
  const archived = season.archived !== null;
  const [on, setOn] = useState(setting.on);
  const [afterClose, setAfterClose] = useState(setting.afterClose);
  const [days, setDays] = useState(setting.offerDays);
  const [done, setDone] = useState(false);
  const dirty =
    !done &&
    !archived &&
    (on !== setting.on || afterClose !== setting.afterClose || days !== setting.offerDays);
  const { dialog, markSaved } = useDiscardGuard(dirty, { discardOnTabTap: true });

  const save = useMutation({
    mutationFn: () =>
      waitlistApi.setSetting(orgId, season.id, {
        expectedVersion: setting.version,
        on,
        afterClose,
        offerDays: days,
      }),
    onMutate: onSubmit,
    onSuccess: (saved) => {
      markSaved();
      setDone(true);
      void cache.changed(saved);
    },
    onError: (error) => {
      if (isApiError(error, "edit_conflict"))
        onConflict({
          changedBy: error.conflict?.changedBy ?? null,
          changedAt: error.conflict?.changedAt ?? new Date().toISOString(),
        });
      else if (isApiError(error, "season_archived"))
        void queryClient.invalidateQueries({ queryKey: queryKeys.season(orgId, season.id) });
      else onFailure(error);
    },
  });

  // A slow save may land after the admin has left: only this page is ever closed.
  const focused = useIsFocused();
  useEffect(() => {
    if (done && focused) router.back();
  }, [done, focused, router]);

  const frozen = archived || save.isPending;
  return (
    <>
      {archived ? (
        <Card testID="waitlist-archived">
          <Text>{SETTINGS.archived}</Text>
        </Card>
      ) : null}
      <Card>
        <SwitchRow
          testID="waitlist-on"
          label={SETTINGS.on}
          value={on}
          disabled={frozen}
          onValueChange={setOn}
        />
        <SwitchRow
          testID="waitlist-after-close"
          label={SETTINGS.afterClose}
          value={afterClose}
          disabled={frozen}
          onValueChange={setAfterClose}
        />
        <Stepper
          testID="waitlist-offer-days"
          label={SETTINGS.days}
          value={days}
          min={OFFER_DAYS_MIN}
          max={OFFER_DAYS_MAX}
          onChange={(next) => {
            if (!frozen) setDays(next);
          }}
        />
      </Card>
      <ActionError
        error={isApiError(save.error, "edit_conflict") ? null : save.error}
        testID="waitlist-settings-error"
        byCode={{ season_archived: SETTINGS.archived }}
      />
      {archived ? null : (
        <Button
          label={SETTINGS.save}
          testID="waitlist-save"
          disabled={!dirty}
          loading={save.isPending}
          onPress={() => save.mutate()}
        />
      )}
      {dialog}
    </>
  );
}
