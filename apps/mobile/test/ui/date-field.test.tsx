/**
 * T012 [FR-001] [SI-5] [SI-8] DateField (`@/ui/DateField`, research R8, plan D14): a button "<field>, <date>" with hint
 * "Opens a calendar"; iOS opens a sheet (inline calendar + Done/Cancel), Android calls
 * `DateTimePickerAndroid.open`; dates are UTC calendar days whatever zone the phone is in.
 *
 * Assumed (see the T012 report): DateField props { label, value: "YYYY-MM-DD" | null, onChange(iso), testID, error? };
 * ids `<id>-sheet`, `<id>-done`, `<id>-cancel` (Appendix A), `<id>-picker` (the DateTimePicker host, new),
 * `<id>-error`; the datetimepicker mock (T040) spreads the picker's props onto a host View and exposes
 * `DateTimePickerAndroid.open`/`dismiss` as jest.fn. The picker answers with a Date at UTC midnight (research R8).
 */
import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { act, userEvent } from "@testing-library/react-native";
import { type ReactElement, useState } from "react";
import { Platform } from "react-native";
import { DateField } from "@/ui/DateField";
import { freezeToday, itIsAccessible, press, textOf } from "../_support";
import { expectAccessible } from "../a11y";
import { renderApp } from "../render";

const MIN = new Date("2000-01-01T00:00:00.000Z");
const MAX = new Date("2099-12-31T00:00:00.000Z");

let seen: string[] = [];
function Harness({ initial = null, error }: { initial?: string | null; error?: string }) {
  const [v, setV] = useState<string | null>(initial);
  return (
    <DateField
      label="Start date"
      value={v}
      error={error}
      onChange={(iso: string) => {
        seen.push(iso);
        setV(iso);
      }}
      testID="df"
    />
  );
}
const open = (el: ReactElement = <Harness />, o: Parameters<typeof renderApp>[1] = {}) =>
  renderApp(el, o);

const utcMidnight = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const set = (d: Date) => ({ type: "set", nativeEvent: { timestamp: d.getTime(), utcOffset: 0 } });

async function pickOnSheet(r: Awaited<ReturnType<typeof open>>, d: Date) {
  const props = r.byTestId("df-picker").props;
  await act(async () => {
    (props.onChange as (e: unknown, d: Date) => void)(set(d), d);
  });
}

const androidOpen = () => DateTimePickerAndroid.open as unknown as jest.Mock;
const lastAndroid = () =>
  androidOpen().mock.calls.at(-1)?.[0] as {
    mode: string;
    display: string;
    value: Date;
    minimumDate: Date;
    maximumDate: Date;
    timeZoneName: string;
    onChange: (e: unknown, d?: Date) => void;
  };

let os: { restore(): void } | undefined;
const platform = (name: "ios" | "android") => {
  os = jest.replaceProperty(Platform, "OS", name);
};
beforeEach(() => {
  seen = [];
  androidOpen().mockClear?.();
});
afterEach(() => {
  os?.restore();
  os = undefined;
});

describe("[FR-001] [XI] the field", () => {
  it("unset: a button 'Start date, not set' with the hint and the placeholder text", async () => {
    const r = await open();
    const f = r.byTestId("df");
    expect(f.props.accessibilityRole).toBe("button");
    expect(f.props.accessibilityLabel).toBe("Start date, not set");
    expect(f.props.accessibilityHint).toBe("Opens a calendar");
    expect(textOf(f)).toContain("Choose a date");
  });

  it("set: 'Start date, August 3, 2027' and the short date as text", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    const f = r.byTestId("df");
    expect(f.props.accessibilityLabel).toBe("Start date, August 3, 2027");
    expect(f.props.accessibilityHint).toBe("Opens a calendar");
    expect(textOf(f)).toContain("Aug 3, 2027");
  });

  it("meets the minimum tap target and shows an error as an alert under the field", async () => {
    const r = await open(<Harness error="Choose a start date." />);
    expect(textOf(r.byTestId("df-error"))).toBe("Choose a start date.");
    await expectAccessible(r);
  });
});

describe("[FR-001] iOS: a sheet with the inline calendar, Done commits", () => {
  beforeEach(() => platform("ios"));

  it("the sheet is closed until the field is pressed, then shows the inline date picker with bounds", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    expect(r.queryByTestId("df-sheet")).toBeNull();
    expect(DateTimePickerAndroid.open).not.toHaveBeenCalled();
    await press(r, "df");
    expect(r.queryByTestId("df-sheet")).not.toBeNull();
    const p = r.byTestId("df-picker").props;
    expect(p.mode).toBe("date");
    expect(p.display).toBe("inline");
    expect(p.timeZoneName).toBe("UTC");
    expect((p.minimumDate as Date).toISOString()).toBe(MIN.toISOString());
    expect((p.maximumDate as Date).toISOString()).toBe(MAX.toISOString());
    expect((p.value as Date).toISOString()).toBe("2027-08-03T00:00:00.000Z");
  });

  it("Done commits the picked day; nothing is committed before Done", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    await press(r, "df");
    await pickOnSheet(r, utcMidnight("2027-09-14"));
    expect(seen).toEqual([]);
    await press(r, "df-done");
    expect(seen).toEqual(["2027-09-14"]);
    expect(r.queryByTestId("df-sheet")).toBeNull();
    expect(r.byTestId("df").props.accessibilityLabel).toBe("Start date, September 14, 2027");
  });

  it("Cancel closes the sheet and changes nothing", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    await press(r, "df");
    await pickOnSheet(r, utcMidnight("2027-09-14"));
    await press(r, "df-cancel");
    expect(seen).toEqual([]);
    expect(r.queryByTestId("df-sheet")).toBeNull();
    expect(r.byTestId("df").props.accessibilityLabel).toBe("Start date, August 3, 2027");
  });

  it("the sheet buttons are named buttons", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    await press(r, "df");
    for (const id of ["df-done", "df-cancel"]) {
      expect(r.byTestId(id).props.accessibilityRole).toBe("button");
    }
    await expectAccessible(r);
  });
});

describe("[FR-001] Android: the system dialog", () => {
  beforeEach(() => platform("android"));

  it("pressing the field opens the dialog with date mode, calendar display, bounds and UTC; no sheet", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    await userEvent.press(r.byTestId("df"));
    expect(DateTimePickerAndroid.open).toHaveBeenCalledTimes(1);
    const a = lastAndroid();
    expect(a.mode).toBe("date");
    expect(a.display).toBe("calendar");
    expect(a.timeZoneName).toBe("UTC");
    expect(a.minimumDate.toISOString()).toBe(MIN.toISOString());
    expect(a.maximumDate.toISOString()).toBe(MAX.toISOString());
    expect(a.value.toISOString()).toBe("2027-08-03T00:00:00.000Z");
    expect(r.queryByTestId("df-sheet")).toBeNull();
  });

  it("'set' commits the day at once", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    await userEvent.press(r.byTestId("df"));
    const d = utcMidnight("2027-10-01");
    await act(async () => lastAndroid().onChange(set(d), d));
    expect(seen).toEqual(["2027-10-01"]);
    expect(r.byTestId("df").props.accessibilityLabel).toBe("Start date, October 1, 2027");
  });

  it("'dismissed' changes nothing", async () => {
    const r = await open(<Harness initial="2027-08-03" />);
    await userEvent.press(r.byTestId("df"));
    await act(async () =>
      lastAndroid().onChange({ type: "dismissed", nativeEvent: {} }, undefined),
    );
    expect(seen).toEqual([]);
    expect(r.byTestId("df").props.accessibilityLabel).toBe("Start date, August 3, 2027");
  });
});

describe("birthday mode (044), Android", () => {
  freezeToday("2026-11-29");

  it("opens the system wheels, no later than today and no earlier than the oldest date under 19", async () => {
    platform("android");
    const r = await open(
      <DateField
        label="Date of birth"
        kind="birthday"
        value={null}
        onChange={() => {}}
        testID="df"
      />,
    );
    await press(r, "df");
    expect(lastAndroid().display).toBe("spinner");
    expect(lastAndroid().minimumDate).toEqual(utcMidnight("2007-11-30"));
    expect(lastAndroid().maximumDate).toEqual(utcMidnight("2026-11-29"));
  });

  it("a stored date older than the limit stays allowed, so the dialog cannot hand back a date nobody chose", async () => {
    platform("android");
    const r = await open(
      <DateField
        label="Date of birth"
        kind="birthday"
        value="2005-03-04"
        onChange={() => {}}
        testID="df"
      />,
    );
    await press(r, "df");
    expect(lastAndroid().value).toEqual(utcMidnight("2005-03-04"));
    expect(lastAndroid().minimumDate).toEqual(utcMidnight("2005-03-04"));
  });
});

// The value handed to the picker and the committed day are UTC-based, so they cannot shift with the phone's zone.
// This runs in whatever zone Node has (jest gives each test file its own `process.env`, so setting `TZ` here would
// not change it). Real zone coverage needs a process started with `TZ=Etc/GMT+6` (UTC-6) or `TZ=Etc/GMT-13` (UTC+13).
describe("[FR-001] [ADR 0013] the picker value and the committed day are UTC calendar days", () => {
  it("iOS: label, the value handed to the picker, and the committed day are the same calendar day", async () => {
    platform("ios");
    const r = await open(<Harness initial="2027-08-03" />);
    expect(r.byTestId("df").props.accessibilityLabel).toBe("Start date, August 3, 2027");
    await press(r, "df");
    expect((r.byTestId("df-picker").props.value as Date).toISOString()).toBe(
      "2027-08-03T00:00:00.000Z",
    );
    await pickOnSheet(r, utcMidnight("2027-11-14"));
    await press(r, "df-done");
    expect(seen).toEqual(["2027-11-14"]);
    expect(r.byTestId("df").props.accessibilityLabel).toBe("Start date, November 14, 2027");
  });

  it("Android: the dialog opens on the same calendar day and 'set' commits it unshifted", async () => {
    platform("android");
    const r = await open(<Harness initial="2027-01-01" />);
    await userEvent.press(r.byTestId("df"));
    expect(lastAndroid().value.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    const d = utcMidnight("2028-02-29");
    await act(async () => lastAndroid().onChange(set(d), d));
    expect(seen).toEqual(["2028-02-29"]);
  });
});

itIsAccessible("[FR-001] [Constitution XI]", "date field (unset)", (v) => open(<Harness />, v));
itIsAccessible("[FR-001] [Constitution XI]", "date field (set)", (v) =>
  open(<Harness initial="2027-08-03" />, v),
);
