import { timeRange } from "@sm/domain";
import { View } from "react-native";
import { AlertText } from "@/features/common/errors";
import { CheckboxRow, DateField, makeStyles, SwitchRow, Text } from "@/ui";
import { FORM, issueSentence, monthDayOf, weekdaysText } from "./wording";

const useStyles = makeStyles((t) => ({
  days: { flexDirection: "row" as const, flexWrap: "wrap" as const, columnGap: t.space.md },
  preview: { gap: t.space.xs },
}));

/** What the server said about a typed rule (`POST …/events/preview`). */
export type Preview = {
  count: number;
  firstDate: string | null;
  lastDate: string | null;
  issue:
    | "before_season_start"
    | "after_season_end"
    | "before_first"
    | "no_dates"
    | "too_many"
    | "past"
    | null;
};

/**
 * "Repeats every week" (practices only, FR-003): the Mon … Sun toggles, First date and Until, and under them what the server says the
 * rule makes: "<n> practices" and "Tuesdays and Thursdays, Sep 7 – Nov 11, 6:00–7:30 PM" (the server's first and last dates, never the
 * typed ones), or the sentence for its issue. Nothing here counts or computes dates (FR-017).
 */
export function RepeatFields({
  on,
  onToggle,
  weekdays,
  onWeekday,
  firstDate,
  onFirst,
  untilDate,
  onUntil,
  today,
  startTime,
  endTime,
  preview,
  season,
  errors,
}: {
  on: boolean;
  onToggle: (next: boolean) => void;
  weekdays: ReadonlySet<number>;
  onWeekday: (day: number, next: boolean) => void;
  firstDate: string | null;
  onFirst: (iso: string) => void;
  untilDate: string | null;
  onUntil: (iso: string) => void;
  /** The org's today (where the calendars open). */
  today: string | undefined;
  startTime: string | null;
  endTime: string | null;
  /** Shown only when it answers the rule as typed now. */
  preview: Preview | undefined;
  season: { name: string; startDate: string; endDate: string } | undefined;
  errors: { days?: string; first?: string; until?: string };
}) {
  const styles = useStyles();
  return (
    <View>
      <SwitchRow
        label={FORM.repeat}
        value={on}
        onValueChange={onToggle}
        testID="add-event-repeat"
      />
      {on ? (
        <View>
          <View style={styles.days}>
            {FORM.days.map((name, i) => (
              <CheckboxRow
                key={name}
                label={name}
                checked={weekdays.has(i + 1)}
                onChange={(next) => onWeekday(i + 1, next)}
                testID={`add-event-day-${i + 1}`}
              />
            ))}
          </View>
          {errors.days ? <AlertText message={errors.days} testID="add-event-days-error" /> : null}
          <DateField
            label={FORM.firstDate}
            value={firstDate}
            onChange={onFirst}
            {...(today ? { initialValue: today } : null)}
            error={errors.first}
            errorInLabel
            testID="add-event-first"
          />
          <DateField
            label={FORM.until}
            value={untilDate}
            onChange={onUntil}
            {...((firstDate ?? today) ? { initialValue: (firstDate ?? today) as string } : null)}
            error={errors.until}
            errorInLabel
            testID="add-event-until"
          />
          {preview ? (
            <View style={styles.preview} accessibilityLiveRegion="polite">
              {preview.issue && season ? (
                <Text tone="danger" testID="add-event-preview-issue">
                  {issueSentence(preview.issue, {
                    seasonName: season.name,
                    seasonStart: season.startDate,
                    seasonEnd: season.endDate,
                    count: preview.count,
                  })}
                </Text>
              ) : preview.count > 0 && preview.firstDate && preview.lastDate ? (
                <>
                  <Text variant="label" testID="add-event-preview">
                    {`${preview.count} ${preview.count === 1 ? "practice" : "practices"}`}
                  </Text>
                  <Text tone="muted" testID="add-event-preview-summary">
                    {`${weekdaysText([...weekdays])}, ${monthDayOf(preview.firstDate)} – ${monthDayOf(preview.lastDate)}${
                      startTime && endTime ? `, ${timeRange(startTime, endTime)}` : ""
                    }`}
                  </Text>
                </>
              ) : null}
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
