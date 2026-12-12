import { View } from "react-native";
import { Heading, IconButton, makeStyles, Tappable, Text } from "@/ui";
import { ROW_MAX_FONT_SCALE } from "@/ui/Row";
import { dayCellLabel, monthCells, monthTitle } from "./month";
import { SCHEDULE_VIEW } from "./wording";

/** A day's events after the chip filter: how many, and whether every one is cancelled (a hollow dot). */
export type DayMark = { n: number; allCancelled: boolean };

const useStyles = makeStyles((t) => ({
  root: { gap: t.space.sm },
  bar: { flexDirection: "row" as const, alignItems: "center" as const, gap: t.space.sm },
  title: { flex: 1 },
  week: { flexDirection: "row" as const },
  letter: { flex: 1, alignItems: "center" as const },
  cell: { flex: 1, minHeight: t.size.minTapTarget },
  // The face inside a cell: today has an outline, the chosen day a fill (shape, not colour alone: FR-009).
  face: {
    flex: 1,
    minHeight: t.size.minTapTarget,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline * 2,
    borderColor: t.color.background,
    paddingVertical: t.space.xs,
    gap: t.space.xs,
  },
  today: { borderColor: t.color.accent },
  chosen: { backgroundColor: t.color.accent, borderColor: t.color.accent },
  dotSpace: { height: t.space.sm },
  dot: {
    width: t.space.sm,
    height: t.space.sm,
    borderRadius: t.radius.full,
    backgroundColor: t.color.accent,
  },
  dotOnChosen: { backgroundColor: t.color.onAccent },
  hollow: {
    width: t.space.sm,
    height: t.space.sm,
    borderRadius: t.radius.full,
    borderWidth: t.size.hairline * 2,
    borderColor: t.color.accent,
  },
  hollowOnChosen: { borderColor: t.color.onAccent },
}));

/**
 * The Month view's top (spec US1 AS-3 to AS-5, FR-003): ‹ "September 2027" ›, the weekday letters (hidden from the screen reader:
 * each cell says its own weekday), and a 7-column grid, Sunday first. Days from today on are buttons; days before are muted text.
 * A day with events has a dot under its number: filled, or hollow when every event that day is cancelled.
 */
export function MonthView({
  month,
  today,
  day,
  marks,
  canPrev,
  canNext,
  onPrev,
  onNext,
  onDay,
}: {
  month: string;
  today: string;
  day: string | null;
  marks: ReadonlyMap<string, DayMark>;
  canPrev: boolean;
  canNext: boolean;
  onPrev: () => void;
  onNext: () => void;
  onDay: (day: string) => void;
}) {
  const styles = useStyles();
  const cells = monthCells(month);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const week = cells.slice(i, i + 7);
    while (week.length < 7) week.push(null);
    weeks.push(week);
  }
  return (
    <View style={styles.root} testID="schedule-month">
      <View style={styles.bar}>
        <IconButton
          icon="back"
          label={SCHEDULE_VIEW.previousMonth}
          onPress={onPrev}
          disabled={!canPrev}
          testID="schedule-month-prev"
        />
        <View style={styles.title}>
          <Heading level="heading" align="center" testID="schedule-month-title">
            {monthTitle(month)}
          </Heading>
        </View>
        <IconButton
          icon="chevron"
          label={SCHEDULE_VIEW.nextMonth}
          onPress={onNext}
          disabled={!canNext}
          testID="schedule-month-next"
        />
      </View>
      <View
        style={styles.week}
        testID="schedule-month-weekdays"
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
      >
        {SCHEDULE_VIEW.weekdays.map((w, i) => (
          <View key={`${w}${String(i)}`} style={styles.letter}>
            <Text variant="caption" tone="muted" maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}>
              {w}
            </Text>
          </View>
        ))}
      </View>
      {weeks.map((week) => (
        <View key={week.find((d) => d !== null) ?? ""} style={styles.week}>
          {week.map((iso, i) =>
            iso === null ? (
              <View key={`blank${String(i)}`} style={styles.cell} />
            ) : (
              <DayCell
                key={iso}
                iso={iso}
                today={today}
                chosen={iso === day}
                mark={marks.get(iso)}
                onPress={() => onDay(iso)}
              />
            ),
          )}
        </View>
      ))}
    </View>
  );
}

function DayCell({
  iso,
  today,
  chosen,
  mark,
  onPress,
}: {
  iso: string;
  today: string;
  chosen: boolean;
  mark: DayMark | undefined;
  onPress: () => void;
}) {
  const styles = useStyles();
  const past = iso < today;
  const label = dayCellLabel(iso, today, mark?.n ?? 0, mark?.allCancelled ?? false);
  const face = (
    <View style={[styles.face, iso === today && styles.today, chosen && styles.chosen]}>
      <Text
        variant="body"
        tone={chosen ? "onAccent" : past ? "muted" : "default"}
        maxFontSizeMultiplier={ROW_MAX_FONT_SCALE}
        importantForAccessibility="no"
      >
        {String(Number(iso.slice(8, 10)))}
      </Text>
      {mark && mark.n > 0 ? (
        <View
          testID={`schedule-month-dot-${iso}`}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={
            mark.allCancelled
              ? [styles.hollow, chosen && styles.hollowOnChosen]
              : [styles.dot, chosen && styles.dotOnChosen]
          }
        />
      ) : (
        <View style={styles.dotSpace} />
      )}
    </View>
  );
  if (past)
    return (
      <View
        style={styles.cell}
        testID={`schedule-month-day-${iso}`}
        accessible
        accessibilityLabel={label}
      >
        {face}
      </View>
    );
  return (
    <View style={styles.cell}>
      <Tappable
        label={label}
        selected={chosen}
        onPress={onPress}
        testID={`schedule-month-day-${iso}`}
      >
        {face}
      </Tappable>
    </View>
  );
}
