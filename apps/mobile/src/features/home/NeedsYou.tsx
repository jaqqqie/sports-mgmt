import type { NeedsYouItem } from "@sm/contracts";
import { listAnd } from "@sm/domain";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ComponentRef, useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import { announce } from "@/a11y/announce";
import { focusNode } from "@/a11y/focus";
import { isApiError } from "@/api/client";
import { queryKeys } from "@/api/keys";
import { describeError, LoadError } from "@/features/common/errors";
import { waitlistApi } from "@/features/waitlist/waitlistApi";
import { ENTRY, JOIN } from "@/features/waitlist/wording";
import { Button, ConfirmDialog, Heading, makeStyles, Text } from "@/ui";
import { ROW_MAX_FONT_SCALE, TRAILING_BELOW_FONT_SCALE } from "@/ui/Row";
import { MaxFontScaleContext } from "@/ui/Text";
import { useNeedsYou } from "./useNeedsYou";
import { NEEDS } from "./wording";

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  row: {
    minHeight: t.size.minTapTarget,
    paddingVertical: t.space.md,
    paddingHorizontal: t.space.lg,
    gap: t.space.md,
    backgroundColor: t.color.surface,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline,
    borderColor: t.color.border,
  },
  beside: { flexDirection: "row" as const, alignItems: "center" as const },
  text: { flex: 1, gap: t.space.xs },
}));

type Offer = Extract<NeedsYouItem, { kind: "place_offer" }>;

/** The key, sentence, second line, button words and spoken button label of one item (contracts "Wording"). */
function itemView(item: NeedsYouItem) {
  if (item.kind === "place_offer") {
    const sentence = `${item.child.name} · ${item.seasonName}: ${JOIN.offered(item.divisionName, item.offerUntil)}`;
    return {
      key: `offer-${item.entryId}`,
      sentence,
      detail: item.orgName,
      button: JOIN.finish,
      spoken: `${JOIN.finish} for ${item.child.name}, ${item.seasonName}`,
    };
  }
  const names = listAnd(item.children.map((c) => c.name));
  return {
    key: `signup-${item.seasonId}`,
    sentence: NEEDS.signUp(names, item.seasonName, item.closeDate),
    detail: item.orgName,
    button: NEEDS.signUpButton,
    spoken: NEEDS.signUpSpoken(names, item.seasonName),
  };
}

function NeedsRow({
  item,
  onAct,
  buttonRef,
  onDecline,
  declineRef,
}: {
  item: NeedsYouItem;
  onAct: () => void;
  buttonRef: (node: unknown) => void;
  onDecline: () => void;
  declineRef: (node: unknown) => void;
}) {
  const styles = useStyles();
  const { fontScale } = useWindowDimensions();
  const v = itemView(item);
  const label = v.detail ? `${v.sentence}, ${v.detail}` : v.sentence;
  return (
    <View
      testID={`home-needs-row-${v.key}`}
      style={[styles.row, fontScale < TRAILING_BELOW_FONT_SCALE && styles.beside]}
    >
      <MaxFontScaleContext.Provider value={ROW_MAX_FONT_SCALE}>
        <View
          accessible
          accessibilityLabel={label}
          testID={`home-needs-text-${v.key}`}
          style={styles.text}
        >
          <Text variant="body">{v.sentence}</Text>
          {v.detail ? (
            <Text variant="caption" tone="muted">
              {v.detail}
            </Text>
          ) : null}
        </View>
        <Button
          ref={buttonRef}
          variant="secondary"
          label={v.button}
          accessibilityLabel={v.spoken}
          onPress={onAct}
          testID={`home-needs-action-${v.key}`}
        />
        {item.kind === "place_offer" ? (
          <Button
            ref={declineRef}
            variant="secondary"
            label={ENTRY.noThanks}
            accessibilityLabel={`${ENTRY.noThanks}, ${item.child.name}, ${item.seasonName}`}
            onPress={onDecline}
            testID={`home-needs-decline-${v.key}`}
          />
        ) : null}
      </MaxFontScaleContext.Provider>
    </View>
  );
}

/**
 * Home's Needs you (spec 016): what waits on this adult (a place offered to a child, 050; an open sign-up), one row each with one outline
 * button opening today's page; an offer also has "No thanks", which asks first. Absent while the first read is out and when there is nothing (FR-004); a failed read shows the
 * heading and the error box. Read again when Home comes back into view (FR-006).
 */
export function NeedsYou({
  onAct,
  refFor,
}: {
  onAct: (item: NeedsYouItem, openerId: string) => void;
  refFor: (id: string) => (node: unknown) => void;
}) {
  const styles = useStyles();
  const query = useNeedsYou();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState<Offer | null>(null);
  const declineId = (o: Offer) => `home-needs-decline-offer-${o.entryId}`;
  const nodes = useRef(new Map<string, unknown>()).current;
  /** The offer is gone: read what depends on it again; focus goes to the heading, if any row is left. */
  const headingRef = useRef<ComponentRef<typeof Text>>(null);
  const done = async (o: Offer) => {
    setAsking(null);
    await Promise.all(
      [
        queryKeys.childRegistrations(o.child.id),
        queryKeys.childActivity(o.child.id),
        queryKeys.needsYou,
      ].map((queryKey) => queryClient.invalidateQueries({ queryKey })),
    );
    focusNode(headingRef.current);
  };
  const decline = useMutation({
    mutationFn: (o: Offer) => waitlistApi.leave(o.child.id, o.entryId),
    onSuccess: (_done, o) => {
      announce(ENTRY.leave);
      return done(o);
    },
    // Already ended (the other guardian, or the club): there is nothing left to turn down.
    onError: async (error, o) => {
      if (isApiError(error, "gone")) await done(o);
    },
  });
  const words = asking ? ENTRY.declineAsk : null;
  const items = query.data?.items ?? [];
  const failed = query.isError;
  if (!failed && items.length === 0) return null;
  return (
    <View testID="home-needs" style={styles.section}>
      <Heading ref={headingRef} level="heading" testID="home-needs-heading">
        {NEEDS.heading}
      </Heading>
      {failed ? <LoadError error={query.error} onRetry={() => void query.refetch()} /> : null}
      {items.map((item) => {
        const id = `home-needs-action-${itemView(item).key}`;
        return (
          <NeedsRow
            key={id}
            item={item}
            buttonRef={refFor(id)}
            onAct={() => onAct(item, id)}
            declineRef={(node) => {
              if (item.kind === "place_offer") nodes.set(declineId(item), node);
            }}
            onDecline={() => {
              if (item.kind !== "place_offer") return;
              decline.reset();
              setAsking(item);
            }}
          />
        );
      })}
      <ConfirmDialog
        visible={asking !== null}
        testIDPrefix="waitlist-leave-ask"
        title={asking && words ? words.title(asking.child.name, asking.divisionName) : ""}
        message={words?.message ?? ""}
        confirmLabel={words?.confirm ?? ""}
        cancelLabel={ENTRY.cancel}
        destructive
        confirmDisabled={decline.isPending}
        error={decline.error ? describeError(decline.error).message : null}
        onConfirm={() => asking && !decline.isPending && decline.mutate(asking)}
        onCancel={() => {
          const id = asking ? declineId(asking) : null;
          setAsking(null);
          if (id) focusNode(nodes.get(id) as never);
        }}
      />
    </View>
  );
}
