import type { EditConflict, SeasonWaiver, SeasonWaivers } from "@sm/contracts";
import {
  CHILD_SIGNS_AT_FIRST,
  formatMoney,
  parseMoneyInput,
  WAIVER_KINDS,
  type WaiverKind,
} from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Stack } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, AlertText, LoadError, retryTransient } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useSeason } from "@/features/seasons/useSeasonQueries";
import {
  Button,
  Card,
  ConfirmDialog,
  Heading,
  Placeholder,
  Screen,
  SwitchRow,
  Text,
  TextField,
} from "@/ui";
import { PdfViewer } from "./PdfViewer";
import { pickPdf } from "./pickPdf";
import { waiverApi } from "./waiverApi";
import { ADMIN, PAPER } from "./wording";

type Change = {
  kind: WaiverKind;
  run: () => Promise<SeasonWaivers | null>;
  /** The amount being typed was not part of this change, so it stays in the box. */
  keepsAmount?: boolean;
};
type Conflict = Pick<EditConflict, "changedBy" | "changedAt">;

/** A season's papers to sign (049, A1, A3; mockup A4, top half). Read only once the season is archived. */
export function WaiversScreen({ orgId, seasonId }: { orgId: string; seasonId: string }) {
  const queryClient = useQueryClient();
  const key = queryKeys.seasonWaivers(orgId, seasonId);
  const season = useSeason(orgId, seasonId);
  const query = useQuery({
    queryKey: key,
    queryFn: () => waiverApi.season(orgId, seasonId),
    retry: retryTransient,
  });
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  useEffect(() => {
    if (query.error) onFailure(query.error);
  }, [query.error, onFailure]);
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(headingRef, true);

  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [viewing, setViewing] = useState<SeasonWaiver | null>(null);
  const [removing, setRemoving] = useState<SeasonWaiver | null>(null);
  // The equipment amount as typed; null while it is what is saved.
  const [typed, setTyped] = useState<string | null>(null);

  const change = useMutation({
    mutationFn: (c: Change) => c.run(),
    onMutate: () => setConflict(null),
    onSuccess: (saved, { kind, keepsAmount }) => {
      if (!saved) return;
      queryClient.setQueryData(key, saved);
      if (kind === "equipment" && !keepsAmount) setTyped(null);
    },
    onError: (error) => {
      if (isApiError(error, "edit_conflict")) {
        setConflict({
          changedBy: error.conflict?.changedBy ?? null,
          changedAt: error.conflict?.changedAt ?? new Date().toISOString(),
        });
        void query.refetch();
      } else if (isApiError(error, "season_archived")) void season.refetch();
      else onFailure(error);
    },
  });

  const waivers = query.data?.waivers;
  const equipment = waivers?.find((w) => w.kind === "equipment");
  const savedText = equipment?.amountCents ? formatMoney(equipment.amountCents).slice(1) : "";
  const text = typed ?? savedText.replaceAll(",", "");
  const parsed = parseMoneyInput(text);
  const amount = parsed.ok ? parsed.cents : null;
  const { dialog } = useDiscardGuard(typed !== null && typed !== savedText.replaceAll(",", ""), {
    discardOnTabTap: true,
  });
  const archived = season.data?.archived != null;
  const busy = change.isPending;

  const set = (
    kind: WaiverKind,
    saved: SeasonWaiver | undefined,
    next: { fileId: string; childSigns: boolean },
  ) =>
    waiverApi.set(orgId, seasonId, kind, {
      expectedVersion: saved?.version ?? 0,
      fileId: next.fileId,
      childSigns: next.childSigns,
      // An amount still being typed is not the one to save with a switch or a new PDF, unless the box holds a good one.
      amountCents: kind === "equipment" ? (amount ?? saved?.amountCents ?? null) : null,
    });
  const choose = (kind: WaiverKind, saved: SeasonWaiver | undefined) =>
    change.mutate({
      kind,
      run: async () => {
        const picked = await pickPdf(`${PAPER[kind]}.pdf`);
        if (!picked) return null;
        const { fileId } = await waiverApi.upload(orgId, picked.name, picked.bytes);
        return set(kind, saved, {
          fileId,
          childSigns: saved?.childSigns ?? CHILD_SIGNS_AT_FIRST.has(kind),
        });
      },
    });

  const failure = (kind: WaiverKind) => {
    const { error, variables } = change;
    if (!error || variables?.kind !== kind || isApiError(error, "edit_conflict")) return null;
    const file = isApiError(error, "validation_failed") ? error.fields?.file : undefined;
    return file ? (
      <AlertText
        message={
          file === "too_big" ? ADMIN.tooBig : file === "no_room" ? ADMIN.noRoom : ADMIN.notPdf
        }
        testID={`waiver-${kind}-error`}
      />
    ) : (
      <ActionError
        error={error}
        testID={`waiver-${kind}-error`}
        byCode={{ season_archived: ADMIN.archived }}
      />
    );
  };

  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: ADMIN.title }} />
      <Heading ref={headingRef}>{ADMIN.section}</Heading>
      <Text>{ADMIN.lead}</Text>
      <Text tone="muted">{ADMIN.changes}</Text>
      <Text tone="muted">{ADMIN.advice}</Text>
      {query.isError && !query.data ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {season.isError && !season.data ? (
        <LoadError error={season.error} onRetry={() => void season.refetch()} />
      ) : null}
      {query.isPending || season.isPending ? <Placeholder /> : null}
      {archived ? (
        <Card testID="waivers-archived">
          <Text>{ADMIN.archived}</Text>
        </Card>
      ) : null}
      {conflict ? <ConflictBanner testID="waivers-conflict" conflict={conflict} /> : null}
      {waivers && !waivers.some((w) => w.kind === "liability") ? (
        <Card testID="no-liability">
          <Text tone="danger" accessibilityRole="alert">
            {ADMIN.noLiability}
          </Text>
        </Card>
      ) : null}
      {waivers && season.data
        ? WAIVER_KINDS.map((kind) => {
            const saved = waivers.find((w) => w.kind === kind);
            const forGear = kind === "equipment";
            const working = busy && change.variables?.kind === kind;
            const id = (part: string) => `waiver-${kind}-${part}`;
            return (
              <Card key={kind} testID={`waiver-${kind}`}>
                <Heading level="heading">{PAPER[kind]}</Heading>
                <Text tone="muted">
                  {saved ? `${saved.name} · ${ADMIN.size(saved.byteSize)}` : ADMIN.none}
                </Text>
                {kind === "photo" ? <Text testID={id("optional")}>{ADMIN.photoNo}</Text> : null}
                {forGear ? (
                  <TextField
                    label={ADMIN.amount}
                    hint={ADMIN.amountHint}
                    testID={id("amount")}
                    value={text}
                    onChangeText={setTyped}
                    keyboardType="decimal-pad"
                    editable={!archived && !busy}
                    {...(text !== "" && amount === null ? { error: ADMIN.amountInvalid } : null)}
                  />
                ) : null}
                {forGear && saved && !archived && amount !== saved.amountCents ? (
                  <Button
                    label={ADMIN.saveAmount}
                    testID={id("save-amount")}
                    disabled={busy || amount === null}
                    onPress={() => change.mutate({ kind, run: () => set(kind, saved, saved) })}
                  />
                ) : null}
                {saved ? (
                  <>
                    <SwitchRow
                      testID={id("child-signs")}
                      label={ADMIN.childSigns}
                      value={saved.childSigns}
                      disabled={archived || busy}
                      onValueChange={(childSigns) =>
                        change.mutate({
                          kind,
                          keepsAmount: true,
                          run: () =>
                            waiverApi.set(orgId, seasonId, kind, {
                              expectedVersion: saved.version,
                              fileId: saved.fileId,
                              childSigns,
                              amountCents: saved.amountCents,
                            }),
                        })
                      }
                    />
                    <Button
                      variant="secondary"
                      label={ADMIN.look}
                      accessibilityLabel={`${ADMIN.look}, ${PAPER[kind]}`}
                      testID={id("look")}
                      onPress={() => setViewing(saved)}
                    />
                  </>
                ) : null}
                {archived ? null : (
                  <Button
                    variant="secondary"
                    label={saved ? ADMIN.replace : ADMIN.add}
                    accessibilityLabel={`${saved ? ADMIN.replace : ADMIN.add}, ${PAPER[kind]}`}
                    testID={id("choose")}
                    loading={working}
                    disabled={busy || (forGear && amount === null)}
                    onPress={() => choose(kind, saved)}
                  />
                )}
                {saved && !archived ? (
                  <Button
                    variant="secondary"
                    label={ADMIN.remove}
                    accessibilityLabel={`${ADMIN.remove}, ${PAPER[kind]}`}
                    testID={id("remove")}
                    disabled={busy}
                    onPress={() => setRemoving(saved)}
                  />
                ) : null}
                {failure(kind)}
              </Card>
            );
          })
        : null}
      <ConfirmDialog
        visible={removing !== null}
        testIDPrefix="waiver-remove"
        title={removing ? ADMIN.removeConfirm.title(PAPER[removing.kind]) : ""}
        message={ADMIN.removeConfirm.message}
        confirmLabel={ADMIN.removeConfirm.confirm}
        cancelLabel="Cancel"
        destructive
        onConfirm={() => {
          const gone = removing;
          setRemoving(null);
          if (!gone) return;
          change.mutate({
            kind: gone.kind,
            run: () => waiverApi.remove(orgId, seasonId, gone.kind, gone.version),
          });
        }}
        onCancel={() => setRemoving(null)}
      />
      {viewing ? (
        <PdfViewer
          kind={viewing.kind}
          load={() => waiverApi.file(orgId, viewing.fileId)}
          onClose={() => setViewing(null)}
        />
      ) : null}
      {dialog}
    </Screen>
  );
}
