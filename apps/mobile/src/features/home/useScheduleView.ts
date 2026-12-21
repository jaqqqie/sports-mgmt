import { useCallback, useState } from "react";
import { monthOf } from "./month";

export type ScheduleMode = "list" | "month";
/**
 * What the Schedule tab shows (specs/017-schedule-month plan D4): the mode, the chosen child (null = All), the month shown in Month
 * ("2027-09") and its chosen day. `day` null means "the month's first day with an event, once known" (spec US1 AS-5). Kept in the
 * tab's root, so it lasts while the root stays mounted (an event page and Back, tab switches), not across a restart.
 */
export type ScheduleView = {
  mode: ScheduleMode;
  childId: string | null;
  month: string;
  day: string | null;
};

export function useScheduleView(today: string): ScheduleView & {
  setMode: (m: ScheduleMode) => void;
  setChild: (id: string | null) => void;
  setMonth: (month: string) => void;
  /** Switch to Month showing `month` (List's "See more in Month"); its day is the first with an event. */
  openMonth: (month: string) => void;
  setDay: (day: string) => void;
} {
  const [view, setView] = useState<ScheduleView>(() => ({
    mode: "list",
    childId: null,
    month: monthOf(today),
    day: today,
  }));
  // Opening Month shows today's month with today chosen (spec contract "Opened by a tap").
  const setMode = useCallback(
    (mode: ScheduleMode) =>
      setView((v) =>
        v.mode === mode
          ? v
          : mode === "month"
            ? { ...v, mode, month: monthOf(today), day: today }
            : { ...v, mode },
      ),
    [today],
  );
  const setChild = useCallback(
    (childId: string | null) => setView((v) => (v.childId === childId ? v : { ...v, childId })),
    [],
  );
  const setMonth = useCallback((month: string) => setView((v) => ({ ...v, month, day: null })), []);
  const openMonth = useCallback(
    (month: string) => setView((v) => ({ ...v, mode: "month", month, day: null })),
    [],
  );
  const setDay = useCallback((day: string) => setView((v) => ({ ...v, day })), []);
  return { ...view, setMode, setChild, setMonth, openMonth, setDay };
}
