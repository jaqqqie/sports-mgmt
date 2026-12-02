/**
 * Test double for `@react-native-community/datetimepicker` (research R8). The default export is a host `View` that
 * takes the picker's props as they are (`mode`, `display`, `value`, `minimumDate`, `maximumDate`, `timeZoneName`,
 * `onChange`, and the `testID` DateField gives it: `<fieldTestID>-picker`), so a test reads them off the element
 * and calls `props.onChange(event, date)` to pick a day. `DateTimePickerAndroid.open`/`dismiss` are `jest.fn`s;
 * a test reads the last call's options (`onChange` included) and invokes it with `{ type: "set" | "dismissed" }`.
 */
import { jest } from "@jest/globals";
import type { ComponentProps } from "react";
import { View } from "react-native";

export default function DateTimePicker(
  props: ComponentProps<typeof View> & Record<string, unknown>,
) {
  return <View {...props} />;
}

export const DateTimePickerAndroid = {
  open: jest.fn(),
  dismiss: jest.fn(),
};
