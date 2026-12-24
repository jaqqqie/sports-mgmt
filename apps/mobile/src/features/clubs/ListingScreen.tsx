import type { Listing } from "@sm/contracts";
import { formatMoney } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Stack, useIsFocused, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { useFocusWhenReady } from "@/a11y/focus";
import { type ApiConflict, isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { ActionError, LoadError } from "@/features/common/errors";
import { useDiscardGuard } from "@/features/common/useDiscardGuard";
import { ConflictBanner } from "@/features/seasons/ConflictBanner";
import { useNotApproved } from "@/features/start/useNotApproved";
import { NOT_APPROVED } from "@/features/start/wording";
import {
  Button,
  Card,
  Heading,
  Placeholder,
  RadioGroup,
  RadioOption,
  Screen,
  Text,
  TextField,
} from "@/ui";
import { clubsApi, type ListingOwner } from "./clubsApi";
import {
  type ListingErrors,
  type ListingValues,
  requestOf,
  validateListing,
  valuesOf,
} from "./listingForm";
import { listingKey, useListing, useListingFailure, useListingQueryFailure } from "./useListing";
import { FIND, LISTING, placeLine } from "./wording";

type Conflict = Pick<ApiConflict, "changedBy" | "changedAt"> | null;

/**
 * "Who can find us" (046 A5). The form works from the setting as read when the page opened, so a refetch never replaces what was typed.
 * A `409` reads the setting again, shows it and says who changed it.
 */
export function ListingScreen({ owner }: { owner: ListingOwner }) {
  const query = useListing(owner);
  useListingQueryFailure(owner, query.error);
  const [snapshot, setSnapshot] = useState<Listing | null>(null);
  const [seq, setSeq] = useState(0);
  const [conflict, setConflict] = useState<Conflict>(null);
  if (!snapshot && query.data && query.isFetchedAfterMount && !query.isFetching && !query.isError) {
    setSnapshot(query.data);
    setSeq((n) => n + 1);
  }
  return (
    <Screen scroll keyboardPersistTaps>
      <Stack.Screen options={{ title: "" }} />
      <Heading testID="listing-title">{LISTING.title}</Heading>
      {!snapshot && query.isError ? (
        <LoadError error={query.error} onRetry={() => void query.refetch()} />
      ) : null}
      {!snapshot && !query.isError ? <Placeholder /> : null}
      {snapshot ? (
        <ListingForm
          key={seq}
          owner={owner}
          listing={snapshot}
          conflict={conflict}
          onSubmit={() => setConflict(null)}
          onConflict={(c) => {
            setConflict(c);
            void query.refetch();
            setSnapshot(null);
          }}
        />
      ) : null}
    </Screen>
  );
}

/** What parents would see, from the form's town and the setting's `preview`. */
function Preview({ listing, values }: { listing: Listing; values: ListingValues }) {
  const { sports, openSeasons, publicClubCount } = listing.preview;
  const city = values.city.trim();
  const state = values.state.trim().toUpperCase();
  return (
    <Card testID="listing-preview">
      <Text variant="label">{listing.name}</Text>
      <Text variant="caption" tone="muted" testID="listing-preview-place">
        {city || state ? placeLine({ city, state, sports }) : LISTING.previewNoTown}
      </Text>
      {publicClubCount !== null ? (
        <Text variant="caption">{LISTING.publicClubs(publicClubCount)}</Text>
      ) : openSeasons.length === 0 ? (
        <Text variant="caption" tone="muted">
          {FIND.noSignUps}
        </Text>
      ) : (
        <>
          <Text variant="caption" tone="success">
            {FIND.open(openSeasons.length)}
          </Text>
          {openSeasons.map((s) => (
            <Text key={s.name} variant="caption" testID="listing-preview-season">
              {s.feeCents === null ? s.name : `${s.name} · ${formatMoney(s.feeCents)}`}
            </Text>
          ))}
        </>
      )}
    </Card>
  );
}

function ListingForm({
  owner,
  listing,
  conflict,
  onSubmit,
  onConflict,
}: {
  owner: ListingOwner;
  listing: Listing;
  conflict: Conflict;
  onSubmit: () => void;
  onConflict: (conflict: NonNullable<Conflict>) => void;
}) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const onFailure = useListingFailure(owner);
  // Saving a private listing still works while we haven't approved; only "public" is held.
  const held = useNotApproved(owner.kind, owner.id);
  const [initial] = useState(() => valuesOf(listing));
  const [values, setValues] = useState(initial);
  const [errors, setErrors] = useState<ListingErrors>({});
  const [done, setDone] = useState(false);
  const focused = useIsFocused();
  const words = LISTING[owner.kind];
  const dirty = (Object.keys(initial) as (keyof ListingValues)[]).some(
    (k) => values[k] !== initial[k],
  );
  const { dialog, markSaved } = useDiscardGuard(dirty, { discardOnTabTap: true });
  const introRef = useRef<ComponentRef<typeof Text>>(null);
  useFocusWhenReady(introRef, true);

  const change = (next: Partial<ListingValues>) => {
    setValues((v) => ({ ...v, ...next }));
    setErrors((e) => ({
      city: "city" in next ? undefined : e.city,
      state: "state" in next ? undefined : e.state,
    }));
  };

  const save = useMutation({
    mutationFn: (v: ListingValues) => clubsApi.saveListing(owner, requestOf(v, listing.version)),
    onSuccess: (saved) => {
      markSaved();
      queryClient.setQueryData(listingKey(owner), saved);
      void queryClient.invalidateQueries({ queryKey: queryKeys.clubs });
      void queryClient.invalidateQueries({
        queryKey:
          owner.kind === "org"
            ? queryKeys.orgActivity(owner.id)
            : queryKeys.leagueActivity(owner.id),
      });
      if (owner.kind === "league")
        void queryClient.invalidateQueries({ queryKey: queryKeys.league(owner.id), exact: true });
      setDone(true);
    },
    onError: (error) => {
      if (isApiError(error, "edit_conflict")) {
        onConflict(error.conflict ?? { changedBy: null, changedAt: new Date().toISOString() });
      } else if (isApiError(error, "not_approved")) {
        // A stale screen: read the club or league again, so the choice says why.
        change({ isPublic: false });
        void queryClient.invalidateQueries({
          queryKey: owner.kind === "org" ? queryKeys.org(owner.id) : queryKeys.league(owner.id),
          exact: true,
        });
      } else if (isApiError(error, "validation_failed")) {
        setErrors({
          city: error.fields?.city ? LISTING.cityInvalid : undefined,
          state: error.fields?.state ? LISTING.stateInvalid : undefined,
        });
      } else onFailure(error);
    },
  });

  // Back only from this page: a save that ends after the admin left (or while another tab is in front) must not pop that one.
  useEffect(() => {
    if (done && focused) router.back();
  }, [done, focused, router]);

  const submit = () => {
    const found = validateListing(values);
    setErrors(found);
    onSubmit();
    if (found.city || found.state) return;
    save.mutate(values);
  };

  const fieldRefusal =
    isApiError(save.error, "validation_failed") &&
    Boolean(save.error.fields?.city || save.error.fields?.state);
  const actionError = isApiError(save.error, "edit_conflict") || fieldRefusal ? null : save.error;

  return (
    <>
      <Text ref={introRef} testID="listing-for">
        {words.for(listing.name)}
      </Text>
      {words.note ? (
        <Text tone="muted" testID="listing-league-note">
          {words.note}
        </Text>
      ) : null}
      {conflict ? <ConflictBanner testID="listing-conflict" conflict={conflict} /> : null}
      <RadioGroup label={LISTING.title} boxed>
        <RadioOption
          boxed
          label={LISTING.private}
          caption={words.privateCaption}
          selected={!values.isPublic}
          onPress={() => change({ isPublic: false })}
          testID="listing-private"
        />
        <RadioOption
          boxed
          label={LISTING.public}
          caption={words.publicCaption}
          selected={values.isPublic}
          onPress={() => change({ isPublic: true })}
          disabled={held}
          testID="listing-public"
        />
      </RadioGroup>
      {held ? (
        <Text tone="muted" testID="not-approved-reason">
          {NOT_APPROVED.listing}
        </Text>
      ) : null}
      <TextField
        label={LISTING.city}
        value={values.city}
        onChangeText={(city) => change({ city })}
        error={errors.city}
        errorInLabel
        autoCapitalize="words"
        testID="listing-city"
      />
      <TextField
        label={LISTING.state}
        hint={LISTING.stateHint}
        value={values.state}
        onChangeText={(state) => change({ state: state.toUpperCase() })}
        error={errors.state}
        errorInLabel
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={2}
        testID="listing-state"
      />
      <Heading level="heading">{LISTING.preview}</Heading>
      <Preview listing={listing} values={values} />
      <Text variant="caption" tone="muted">
        {LISTING.never}
      </Text>
      <Text variant="caption" tone="muted">
        {words.footer}
      </Text>
      <ActionError
        error={actionError}
        testID="listing-save-error"
        byCode={{ not_approved: NOT_APPROVED.listing }}
        onRetry={submit}
      />
      <Button
        label={LISTING.save}
        testID="listing-save"
        loading={save.isPending}
        onPress={submit}
      />
      {dialog}
    </>
  );
}
