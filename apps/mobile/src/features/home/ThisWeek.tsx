import { eventTitle, timeLabel } from "@sm/domain";
import { View } from "react-native";
import { cancelledLine } from "@/features/schedules/wording";
import { Heading, Icon, makeStyles, Placeholder, StruckText, Tappable, Text, useTheme } from "@/ui";
import { ChildMarks } from "./ChildMarks";
import type { FamilyEvent } from "./familyApi";
import { childNames, dateBlock, HOME, kindWord, weekChangedLine, weekTimeLine } from "./wording";

const ROW_MAX_FONT_SCALE = 2;

const useStyles = makeStyles((t) => ({
  section: { gap: t.space.sm },
  list: {
    backgroundColor: t.color.surface,
    borderRadius: t.radius.lg,
    overflow: "hidden" as const,
  },
  row: {
    minHeight: t.size.minTapTarget,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: t.space.md,
    paddingVertical: t.space.md,
    paddingHorizontal: t.space.lg,
  },
  divider: { borderBottomWidth: t.size.hairline, borderBottomColor: t.color.border },
  date: { width: t.size.minTapTarget, alignItems: "center" as const },
  text: { flex: 1 },
  status: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.xs },
  empty: { padding: t.space.lg },
}));

function WeekRow({
  event,
  last,
  slots,
  onPress,
  rowRef,
}: {
  event: FamilyEvent;
  last: boolean;
  slots: ReadonlyMap<string, number>;
  onPress: () => void;
  rowRef: (node: unknown) => void;
}) {
  const styles = useStyles();
  const t = useTheme();
  const block = dateBlock(event.date);
  const cancelled = event.cancelled;
  const changed = weekChangedLine(event);
  const struck = `${kindWord(event)} ${timeLabel(event.startTime)}`;
  const hide = {
    importantForAccessibility: "no",
    maxFontSizeMultiplier: ROW_MAX_FONT_SCALE,
  } as const;
  const label = [
    `${block.weekday} ${block.day}`,
    childNames(event),
    cancelled ? cancelledLine(cancelled) : null,
    `${event.team.name} ${eventTitle(event)}`,
    cancelled ? null : weekTimeLine(event),
    cancelled ? null : (changed ?? (event.changed ? "Changed" : null)),
    event.location,
  ]
    .filter((x): x is string => x !== null)
    .join(", ");
  return (
    <Tappable ref={rowRef} label={label} onPress={onPress} testID={`home-week-row-${event.id}`}>
      <View style={[styles.row, !last && styles.divider]}>
        <View style={styles.date}>
          <Text variant="caption" tone="muted" {...hide}>
            {block.weekday}
          </Text>
          <Text variant="heading" {...hide}>
            {block.day}
          </Text>
        </View>
        <View style={styles.text}>
          {cancelled ? (
            <>
              <View style={styles.status}>
                <Icon name="cancelled" color="onStatusDanger" />
                <Text variant="label" color="onStatusDanger" {...hide}>
                  {cancelledLine(cancelled)}
                </Text>
              </View>
              <StruckText {...hide}>{struck}</StruckText>
            </>
          ) : (
            <>
              <Text variant="label" {...hide}>
                {`${event.team.name} · ${eventTitle(event)}`}
              </Text>
              <Text variant="caption" tone="muted" {...hide}>
                {weekTimeLine(event)}
              </Text>
              {event.changed ? (
                <View style={styles.status}>
                  <Icon name="changed" color="onStatusWarning" />
                  <Text variant="caption" {...hide}>
                    {changed ?? HOME.changed}
                  </Text>
                </View>
              ) : null}
            </>
          )}
        </View>
        <ChildMarks event={event} slots={slots} size={24} ringColor={t.color.surface} />
      </View>
    </Tappable>
  );
}

/**
 * "This week" (G-1): the other events up to 7 days after the org's today, as one white block of rows: date, title, time line and the
 * children's marks. With none: "Nothing else this week". While the first read is out: placeholder rows.
 */
export function ThisWeek({
  events,
  loading,
  slots,
  onOpen,
  refFor,
}: {
  events: FamilyEvent[];
  loading: boolean;
  slots: ReadonlyMap<string, number>;
  onOpen: (e: FamilyEvent) => void;
  refFor: (id: string) => (node: unknown) => void;
}) {
  const styles = useStyles();
  return (
    <View testID="home-week" style={styles.section}>
      <Heading level="heading">{HOME.thisWeek}</Heading>
      {loading ? (
        <Placeholder rows={2} />
      ) : events.length === 0 ? (
        <View style={[styles.list, styles.empty]}>
          <Text tone="muted" testID="home-week-empty">
            {HOME.nothingElse}
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {events.map((e, i) => (
            <WeekRow
              key={e.id}
              event={e}
              last={i === events.length - 1}
              slots={slots}
              rowRef={refFor(`home-week-row-${e.id}`)}
              onPress={() => onOpen(e)}
            />
          ))}
        </View>
      )}
    </View>
  );
}
