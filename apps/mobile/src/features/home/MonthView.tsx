import { View } from "react-native";
import { ChildMark, Icon, makeStyles, StruckText, Tappable, Text } from "@/ui";
import { ROW_MAX_FONT_SCALE } from "@/ui/Row";
import { type DayContents, dayCellLabel, monthCells } from "./month";
import { SCHEDULE_VIEW } from "./wording";

const MARK_SIZE = 16;

const useStyles = makeStyles((t) => ({
  root: { gap: t.space.xs },
  week: { flexDirection: "row" as const, gap: t.space.xs },
  letter: { flex: 1, alignItems: "center" as const },
  cell: { flex: 1, minHeight: t.size.minTapTarget },
  // The face inside a cell: today has an outline, the chosen day a fill (shape, not colour alone: FR-009).
  face: {
    flex: 1,
    minHeight: t.size.minTapTarget,
    alignItems: "center" as const,
    borderRadius: t.radius.md,
    borderWidth: t.size.hairline * 2,
    borderColor: t.color.background,
    paddingVertical: t.space.xs,
    gap: t.space.xs,
  },
  today: { borderColor: t.color.accent },
  chosen: { backgroundColor: t.color.accent, borderColor: t.color.accent },
  cancelled: { backgroundColor: t.color.statusDanger },
  // A chosen day that is all cancelled keeps its cancelled colour (the struck number needs it) and a thick outline.
  chosenCancelled: { borderColor: t.color.accent, borderWidth: t.size.hairline * 4 },
  // Marks wrap onto a second line rather than grow wider than the cell (2x text, a narrow phone).
  marks: {
    flexDirection: "row" as const,
    flexWrap: "wrap" as const,
    alignItems: "center" as const,
    justifyContent: "center" as const,
    columnGap: t.space.xs,
    rowGap: t.space.xs,
  },
}));

/**
 * The Month view's grid (I-2): the weekday letters (hidden from the screen reader: each cell says its own weekday) and a 7-column
 * grid, Monday first. Days from today on are buttons; days before are muted text. A day with something on shows the marks of the
 * children it is for and a game mark; a day whose events are all cancelled has the cancelled colour, a struck number and icon.
 */
export function MonthView({
  month,
  today,
  day,
  contents,
  onDay,
}: {
  month: string;
  today: string;
  day: string | null;
  contents: ReadonlyMap<string, DayContents>;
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
                contents={contents.get(iso) ?? null}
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
  contents,
  onPress,
}: {
  iso: string;
  today: string;
  chosen: boolean;
  contents: DayContents | null;
  onPress: () => void;
}) {
  const styles = useStyles();
  const past = iso < today;
  const cancelled = contents?.allCancelled === true;
  const label = dayCellLabel(iso, today, contents);
  const number = String(Number(iso.slice(8, 10)));
  const numberProps = {
    maxFontSizeMultiplier: ROW_MAX_FONT_SCALE,
    importantForAccessibility: "no",
  } as const;
  const onDark = chosen && !cancelled;
  const face = (
    <View
      style={[
        styles.face,
        cancelled && styles.cancelled,
        iso === today && styles.today,
        chosen && (cancelled ? styles.chosenCancelled : styles.chosen),
      ]}
    >
      {cancelled ? (
        <StruckText variant="body" {...numberProps}>
          {number}
        </StruckText>
      ) : (
        <Text
          variant="body"
          tone={onDark ? "onAccent" : past ? "muted" : "default"}
          {...numberProps}
        >
          {number}
        </Text>
      )}
      {contents ? (
        <View
          testID={`schedule-month-marks-${iso}`}
          style={styles.marks}
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
        >
          {cancelled ? <Icon name="cancelled" color="onStatusDanger" /> : null}
          {contents.marks.map((c) => (
            <ChildMark key={c.id} name={c.name} colorSlot={c.slot} size={MARK_SIZE} />
          ))}
          {contents.more > 0 ? (
            <Text variant="caption" tone={onDark ? "onAccent" : "default"} {...numberProps}>
              {`+${contents.more}`}
            </Text>
          ) : null}
          {contents.game ? (
            <View testID={`schedule-month-game-${iso}`}>
              <Icon name="game" tone={onDark ? "onAccent" : "default"} />
            </View>
          ) : null}
        </View>
      ) : null}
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
