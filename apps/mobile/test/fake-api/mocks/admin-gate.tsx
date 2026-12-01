/** Stand-in for `@/features/admin/AdminGate` (T040's): renders its children inside a marked wrapper. */
import type { ReactNode } from "react";
import { View } from "react-native";

export function AdminGate({ children }: { children?: ReactNode }) {
  return <View testID="admin-gate">{children}</View>;
}
