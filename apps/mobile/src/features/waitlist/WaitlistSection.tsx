import type { SeasonWaitlist, WaitlistRow } from "@sm/contracts";
import { OFFERS_MAX } from "@sm/domain";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type ComponentRef,
  createRef,
  type ReactNode,
  type RefObject,
  useEffect,
  useRef,
  useState,
} from "react";
import { View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode, useInitialFocus } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { useRefreshOnFocus } from "@/api/refresh-on-focus";
import { ActionError, AlertText, LoadError, retryTransient } from "@/features/common/errors";
import { useRegistrationsFailure } from "@/features/registration/useRegistrationQueries";
import { dayOf } from "@/features/registration/wording";
import { Button, ConfirmDialog, Heading, makeStyles, Sheet, Stepper, Text } from "@/ui";
import { goesOver, OverLimitDialog } from "./OverLimitDialog";
import { waitlistApi } from "./waitlistApi";
import { LINE } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.md },
  group: { gap: t.space.sm },
  head: { gap: t.space.xs, paddingHorizontal: t.space.xs },
  row: {
    gap: t.space.sm,
    padding: t.space.lg,
    borderRadius: t.radius.card,
    backgroundColor: t.color.surface,
  },
  who: { gap: t.space.xs },
  actions: { flexDirection: "row" as const, flexWrap: "wrap" as const, gap: t.space.sm },
}));

type Group = SeasonWaitlist["divisions"][number];
/** What is being offered: one child, or the first `count` in line. Kept as a choice, so a fresh read is offered fresh. */
type Choice = { divisionId: string; entryId: string } | { divisionId: string; count: number };

const fullName = (r: WaitlistRow) => `${r.child.firstName} ${r.child.lastName}`;
/** An offer still running; one that ran out has its place in line again. */
const running = (r: WaitlistRow) => r.offerUntil !== null && !r.offerRanOut;
const inLine = (g: Group) =>
  g.rows.filter((r) => !running(r)).sort((a, b) => (a.position ?? 0) - (b.position ?? 0));

/** The rows a choice means in the line as it is now; empty when it can't be offered any more. */
const rowsOf = (group: Group | undefined, choice: Choice): WaitlistRow[] => {
  if (!group) return [];
  const eligible = inLine(group);
  return "entryId" in choice
    ? eligible.filter((r) => r.id === choice.entryId)
    : eligible.slice(0, choice.count);
};

/** The line changed under the admin: read it again and say so. */
const outOfDate = (error: unknown): boolean =>
  isApiError(error, "edit_conflict") ||
  isApiError(error, "gone") ||
  isApiError(error, "validation_failed");

/** The season's line, read for the Sign-ups list; a 404 (not allowed, or gone) shows nothing. */
export function useSeasonWaitlist(orgId: string, seasonId: string) {
  return useQuery({
    queryKey: queryKeys.seasonWaitlist(orgId, seasonId),
    queryFn: () => waitlistApi.line(orgId, seasonId),
    enabled: orgId !== "" && seasonId !== "",
    retry: retryTransient,
  });
}

export const waitingCount = (line: SeasonWaitlist | undefined): number =>
  (line?.divisions ?? []).reduce((n, g) => n + g.rows.filter((r) => r.position !== null).length, 0);

/**
 * 050: the line on the Sign-ups list, one group per division with someone in it: who, in the order they joined, with Offer (or
 * Take back while an offer runs) and Remove, "Offer several" for a new team, and the places free. Going over the limit asks
 * first; when the server says the place went meanwhile, the same question is asked with fresh numbers. After a removal the
 * division's heading takes the focus (the list's title when the group has gone, `onGone`).
 */
export function WaitlistSection({
  orgId,
  seasonId,
  query,
  onGone,
}: {
  orgId: string;
  seasonId: string;
  query: ReturnType<typeof useSeasonWaitlist>;
  onGone: () => void;
}) {
  const styles = useStyles();
  const queryClient = useQueryClient();
  const onFailure = useRegistrationsFailure(orgId, seasonId);
  const key = queryKeys.seasonWaitlist(orgId, seasonId);
  const data = query.data;
  useRefreshOnFocus(query.refetch);

  const nodes = useRef(new Map<string, RefObject<ComponentRef<typeof View> | null>>()).current;
  const nodeOf = <T,>(id: string): RefObject<T | null> => {
    let ref = nodes.get(id);
    if (!ref) {
      ref = createRef();
      nodes.set(id, ref);
    }
    return ref as unknown as RefObject<T | null>;
  };
  const [focusAfter, setFocusAfter] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (!focusAfter) return;
    setFocusAfter(null);
    const node = focusAfter.map((id) => nodes.get(id)?.current).find(Boolean);
    if (node) focusNode(node);
    else onGone();
  }, [focusAfter, nodes, onGone]);

  const [several, setSeveral] = useState<string | null>(null);
  const [over, setOver] = useState<Choice | null>(null);
  const [removing, setRemoving] = useState<{ row: WaitlistRow; divisionId: string } | null>(null);
  const [changed, setChanged] = useState(false);
  // A second tap before the first is on screen as pending.
  const sending = useRef(false);

  const groupOf = (id: string, line = data) => line?.divisions.find((g) => g.id === id);

  const saved = (line: SeasonWaitlist) => {
    queryClient.setQueryData(key, line);
    // The season's counts and the sign-ups' places.
    void queryClient.invalidateQueries({
      queryKey: queryKeys.season(orgId, seasonId),
      exact: true,
    });
  };
  const failed = async (error: unknown) => {
    if (outOfDate(error)) {
      setChanged(true);
      await query.refetch();
    } else if (isApiError(error, "season_archived") || isApiError(error, "season_ended")) {
      await query.refetch();
    } else onFailure(error);
  };
  const settled = () => {
    sending.current = false;
  };

  const offer = useMutation({
    mutationFn: ({
      rows,
      overLimit,
    }: {
      choice: Choice;
      rows: WaitlistRow[];
      overLimit: boolean;
    }) =>
      waitlistApi.offer(orgId, seasonId, {
        entries: rows.map((r) => ({ id: r.id, expectedVersion: r.version })),
        overLimit,
      }),
    onSuccess: (line, sent) => {
      saved(line);
      announce(LINE.offered(sent.rows.length));
      const first = sent.rows[0];
      setFocusAfter([first ? `row-${first.id}` : "", `group-${sent.choice.divisionId}`]);
    },
    onError: async (error, sent) => {
      if (!isApiError(error, "division_full")) return failed(error);
      // Someone else took the place: the same question, with fresh numbers.
      await query.refetch();
      setOver(sent.choice);
    },
    onSettled: settled,
  });
  const takeBack = useMutation({
    mutationFn: ({ row }: { row: WaitlistRow }) =>
      waitlistApi.takeBack(orgId, seasonId, row.id, row.version),
    onSuccess: (line, { row }) => {
      saved(line);
      announce(LINE.tookBack(fullName(row)));
      setFocusAfter([`row-${row.id}`]);
    },
    onError: failed,
    onSettled: settled,
  });
  const remove = useMutation({
    mutationFn: ({ row }: { row: WaitlistRow; divisionId: string }) =>
      waitlistApi.remove(orgId, seasonId, row.id, row.version),
    onSuccess: (line, { row, divisionId }) => {
      saved(line);
      setRemoving(null);
      announce(LINE.removed(fullName(row)));
      setFocusAfter([`group-${divisionId}`]);
    },
    onError: (error) => {
      setRemoving(null);
      return failed(error);
    },
    onSettled: settled,
  });
  const busy = offer.isPending || takeBack.isPending || remove.isPending;

  const start = (): boolean => {
    if (sending.current) return false;
    sending.current = true;
    setChanged(false);
    offer.reset();
    takeBack.reset();
    remove.reset();
    return true;
  };

  /** `confirmed`: the admin has seen the numbers and said yes. */
  const offerTo = (choice: Choice, confirmed: boolean) => {
    const group = groupOf(choice.divisionId, queryClient.getQueryData<SeasonWaitlist>(key));
    const rows = rowsOf(group, choice);
    if (!group || rows.length === 0) {
      setChanged(true);
      return;
    }
    if (!confirmed && goesOver(group.placeLimit, group.held, rows.length)) {
      setOver(choice);
      return;
    }
    if (start()) offer.mutate({ choice, rows, overLimit: confirmed });
  };

  /** From "Offer several": going over the limit is asked inside its sheet, which stays until the answer. */
  const offerSeveral = (choice: Choice) => {
    const group = groupOf(choice.divisionId, queryClient.getQueryData<SeasonWaitlist>(key));
    const rows = rowsOf(group, choice);
    if (group && rows.length > 0 && goesOver(group.placeLimit, group.held, rows.length)) {
      setOver(choice);
      return;
    }
    setSeveral(null);
    offerTo(choice, false);
  };

  const overGroup = over ? groupOf(over.divisionId) : undefined;
  const overRows = over ? rowsOf(overGroup, over) : [];
  // Nothing left of what was chosen: there is no question to ask.
  useEffect(() => {
    if (!over || overRows.length > 0) return;
    setOver(null);
    setChanged(true);
  }, [over, overRows.length]);

  const failure = [offer.error, takeBack.error, remove.error].find(
    (e) => e && !outOfDate(e) && !isApiError(e, "division_full"),
  );
  const notLoaded = query.isError && !data;
  if (!notLoaded && !changed && (data?.divisions.length ?? 0) === 0) return null;
  const may = data?.can.offer === true;
  const sheetGroup = several ? groupOf(several) : undefined;
  const overDialog = (
    <OverLimitDialog
      full={
        over && overGroup && overRows.length > 0
          ? { name: overGroup.name, held: overGroup.held, limit: overGroup.placeLimit }
          : null
      }
      action="offer"
      count={overRows.length}
      onConfirm={() => {
        const choice = over;
        setOver(null);
        setSeveral(null);
        if (choice) offerTo(choice, true);
      }}
      onCancel={() => setOver(null)}
    />
  );

  return (
    <View style={styles.section}>
      {notLoaded ? <LoadError error={query.error} onRetry={() => void query.refetch()} /> : null}
      {changed ? <AlertText message={LINE.changed} testID="waitlist-changed" /> : null}
      <ActionError
        error={failure ?? null}
        testID="waitlist-error"
        byCode={{ season_archived: LINE.archived, season_ended: LINE.ended }}
      />
      {(data?.divisions ?? []).map((group) => (
        <View key={group.id} style={styles.group} testID={`waitlist-group-${group.id}`}>
          <View style={styles.head}>
            <Heading ref={nodeOf(`group-${group.id}`)} level="heading">
              {group.name}
            </Heading>
            <Text variant="caption" tone="muted">
              {LINE.order}
            </Text>
            {group.free === null ? null : (
              <Text variant="label" testID={`waitlist-free-${group.id}`}>
                {LINE.free(group.free)}
              </Text>
            )}
          </View>
          {may && inLine(group).length > 1 ? (
            <Button
              ref={nodeOf(`several-${group.id}`)}
              variant="secondary"
              label={LINE.several}
              accessibilityLabel={`${LINE.several}, ${group.name}`}
              testID={`waitlist-offer-many-${group.id}`}
              disabled={busy}
              onPress={() => setSeveral(group.id)}
            />
          ) : null}
          {group.rows.map((r) => (
            <EntryRow
              key={r.id}
              row={r}
              may={may}
              busy={busy}
              textRef={nodeOf(`row-${r.id}`)}
              removeRef={nodeOf(`remove-${r.id}`)}
              onOffer={() => offerTo({ divisionId: group.id, entryId: r.id }, false)}
              onTakeBack={() => {
                if (start()) takeBack.mutate({ row: r });
              }}
              onRemove={() => setRemoving({ row: r, divisionId: group.id })}
            />
          ))}
        </View>
      ))}
      {sheetGroup ? (
        <SeveralSheet
          group={sheetGroup}
          onClose={() => {
            setSeveral(null);
            setFocusAfter([`several-${sheetGroup.id}`]);
          }}
          onOffer={(count) => offerSeveral({ divisionId: sheetGroup.id, count })}
        >
          {overDialog}
        </SeveralSheet>
      ) : (
        overDialog
      )}
      <ConfirmDialog
        visible={removing !== null}
        testIDPrefix="waitlist-remove-ask"
        title={removing ? LINE.removeAsk.title(fullName(removing.row)) : ""}
        message={LINE.removeAsk.message}
        confirmLabel={LINE.removeAsk.confirm}
        cancelLabel={LINE.cancel}
        destructive
        confirmDisabled={remove.isPending}
        onConfirm={() => {
          if (removing && start()) remove.mutate(removing);
        }}
        onCancel={() => {
          const id = removing?.row.id;
          setRemoving(null);
          if (id) setFocusAfter([`remove-${id}`]);
        }}
      />
    </View>
  );
}

function EntryRow({
  row,
  may,
  busy,
  textRef,
  removeRef,
  onOffer,
  onTakeBack,
  onRemove,
}: {
  row: WaitlistRow;
  may: boolean;
  busy: boolean;
  textRef: RefObject<ComponentRef<typeof View> | null>;
  removeRef: RefObject<ComponentRef<typeof Button> | null>;
  onOffer: () => void;
  onTakeBack: () => void;
  onRemove: () => void;
}) {
  const styles = useStyles();
  const name = fullName(row);
  const offered = running(row);
  const state = [
    row.position === null ? null : LINE.position(row.position),
    row.offerUntil === null
      ? null
      : row.offerRanOut
        ? LINE.ranOut(row.offerUntil)
        : LINE.until(row.offerUntil),
  ].filter((x): x is string => x !== null);
  const about = [
    LINE.child(row.grade, row.ageOnAsOf),
    LINE.joined(dayOf(row.joinedAt), row.joinedBy),
    ...(row.outsideRange ? [LINE.outside] : []),
  ];
  return (
    <View style={styles.row} testID={`waitlist-row-${row.id}`}>
      <View
        ref={textRef}
        accessible
        accessibilityLabel={[name, ...about, ...state].join(", ")}
        style={styles.who}
      >
        <Text variant="label">{name}</Text>
        {about.map((line) => (
          <Text key={line} tone="muted">
            {line}
          </Text>
        ))}
        {state.map((line) => (
          <Text key={line} testID={`waitlist-state-${row.id}`}>
            {line}
          </Text>
        ))}
      </View>
      {may ? (
        <View style={styles.actions}>
          {offered ? (
            <Button
              variant="secondary"
              label={LINE.takeBack}
              accessibilityLabel={LINE.takeBackSpoken(name)}
              testID={`waitlist-take-back-${row.id}`}
              disabled={busy}
              onPress={onTakeBack}
            />
          ) : (
            <Button
              label={LINE.offer}
              accessibilityLabel={LINE.offerSpoken(name)}
              testID={`waitlist-offer-${row.id}`}
              disabled={busy}
              onPress={onOffer}
            />
          )}
          <Button
            ref={removeRef}
            variant="secondary"
            label={LINE.remove}
            accessibilityLabel={LINE.removeSpoken(name)}
            testID={`waitlist-remove-${row.id}`}
            disabled={busy}
            onPress={onRemove}
          />
        </View>
      ) : null}
    </View>
  );
}

/** How many of the first in line, starting from the free places; at most 50 at once. */
function SeveralSheet({
  group,
  onClose,
  onOffer,
  children,
}: {
  group: Group;
  onClose: () => void;
  onOffer: (count: number) => void;
  /** The over-limit question: a dialog presented from within the sheet's own modal. */
  children: ReactNode;
}) {
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useInitialFocus(titleRef);
  const max = Math.max(1, Math.min(OFFERS_MAX, inLine(group).length));
  const [count, setCount] = useState(() => Math.min(max, Math.max(1, group.free ?? max)));
  const shown = Math.min(count, max);
  return (
    <Sheet testID="waitlist-several-sheet" onClose={onClose}>
      <Heading ref={titleRef} level="heading">
        {LINE.severalTitle(group.name)}
      </Heading>
      {group.free === null ? null : <Text>{LINE.free(group.free)}</Text>}
      <Stepper
        testID="waitlist-several-count"
        label={LINE.severalCount}
        value={shown}
        min={1}
        max={max}
        onChange={setCount}
      />
      <Button
        label={LINE.severalSubmit(shown)}
        testID="waitlist-several-submit"
        onPress={() => onOffer(shown)}
      />
      {children}
    </Sheet>
  );
}
