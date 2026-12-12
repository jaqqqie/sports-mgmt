import type { NeedsYouItem } from "@sm/contracts";
import { listAnd } from "@sm/domain";
import { useWindowDimensions, View } from "react-native";
import { LoadError } from "@/features/common/errors";
import { Button, Heading, makeStyles, Text } from "@/ui";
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

/** The key, sentence, second line, button words and spoken button label of one item (contracts "Wording"). */
function itemView(item: NeedsYouItem) {
  if (item.kind === "confirm_guardian")
    return {
      key: `confirm-${item.inviteId}`,
      sentence: NEEDS.confirm(item.child.name, item.accepterName),
      detail: null,
      button: NEEDS.review,
      spoken: NEEDS.reviewSpoken(item.child.name, item.accepterName),
    };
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
}: {
  item: NeedsYouItem;
  onAct: () => void;
  buttonRef: (node: unknown) => void;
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
      </MaxFontScaleContext.Provider>
    </View>
  );
}

/**
 * Home's Needs you (spec 016): what waits on this adult (an acceptance to confirm, an open sign-up), one row each with one outline
 * button opening today's page. Absent while the first read is out and when there is nothing (FR-004); a failed read shows the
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
  const items = query.data?.items ?? [];
  const failed = query.isError;
  if (!failed && items.length === 0) return null;
  return (
    <View testID="home-needs" style={styles.section}>
      <Heading level="heading" testID="home-needs-heading">
        {NEEDS.heading}
      </Heading>
      {failed ? <LoadError error={query.error} onRetry={() => void query.refetch()} /> : null}
      {items.map((item) => {
        const id = `home-needs-action-${itemView(item).key}`;
        return (
          <NeedsRow key={id} item={item} buttonRef={refFor(id)} onAct={() => onAct(item, id)} />
        );
      })}
    </View>
  );
}
